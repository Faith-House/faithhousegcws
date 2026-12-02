"""Atlas's fixed, deterministic underwriting engine. JSON stdin/stdout only; no code evaluation."""
import sys
import json
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from datetime import date
from statistics import median

VERSION = 'atlas-underwriting-1'
CENT = Decimal('0.01')

def number(value, name, missing, percent=False):
    if value is None or value == '':
        missing.append(name)
        return None
    if isinstance(value, bool):
        raise ValueError(name + ' must be a number, not a boolean.')
    try:
        result = Decimal(str(value))
    except InvalidOperation:
        raise ValueError(name + ' must be a finite number.')
    if not result.is_finite() or result < 0 or result > (100 if percent else 10**10):
        raise ValueError(name + ' is outside its allowed range.')
    return result

def money(value):
    return None if value is None else str(value.quantize(CENT, rounding=ROUND_HALF_UP))

def analyze(data):
    missing, risks, assumptions = [], [], []
    comps = data.get('comps') or []
    if not isinstance(comps, list) or len(comps) > 100:
        raise ValueError('Use at most 100 comparable sales.')
    usable, excluded = [], []
    sqft = number(data.get('squareFeet'), 'squareFeet', [])
    for index, comp in enumerate(comps):
        reason = []
        if not comp.get('userVerified') or comp.get('status') != 'sold': reason.append('not marked as a verified closed sale')
        if not comp.get('source'): reason.append('source missing')
        try:
            sale_date = date.fromisoformat(str(comp.get('saleDate')))
            if sale_date > date.today(): reason.append('sale date is in the future')
            if (date.today() - sale_date).days > 365: reason.append('sale is over one year old')
        except ValueError: reason.append('valid sale date missing')
        if not comp.get('comparabilityNotes'): reason.append('location/condition comparison missing')
        price = number(comp.get('salePrice'), 'comp.salePrice', [])
        size = number(comp.get('squareFeet'), 'comp.squareFeet', [])
        if price is None or price == 0 or size is None or size == 0: reason.append('sale price or size missing')
        # Signed adjustments are allowed, but never silently supplied by a language model.
        raw_adjustment = comp.get('adjustment')
        try:
            adjustment = Decimal(str(raw_adjustment)) if raw_adjustment not in (None, '') else None
            if adjustment is None or not adjustment.is_finite() or abs(adjustment) > 10**9: reason.append('explicit adjustment missing or invalid')
        except InvalidOperation:
            adjustment = None
            reason.append('adjustment invalid')
        if reason:
            excluded.append({'id':comp.get('id'), 'address':comp.get('address'), 'reasons':reason})
        else:
            adjusted = price + adjustment
            if adjusted <= 0: raise ValueError('A comparable adjusted price must be positive.')
            usable.append({'id':comp.get('id'), 'address':comp.get('address'), 'source':comp.get('source'), 'saleDate':comp.get('saleDate'), 'salePrice':money(price), 'adjustment':money(adjustment), 'adjustedPrice':money(adjusted), 'pricePerFoot':money(price/size), 'comparabilityNotes':comp['comparabilityNotes']})
    arv_data = data.get('arv') or {}
    if not isinstance(arv_data, dict): raise ValueError('ARV needs low, base, and high values.')
    if not arv_data and len(usable) >= 3:
        prices = sorted(Decimal(c['adjustedPrice']) for c in usable)
        arv_data = {'low':prices[0], 'base':median(prices), 'high':prices[-1]}
        assumptions.append('ARV range uses the minimum, median and maximum of user-verified adjusted comps; this is not an appraisal.')
    elif arv_data:
        assumptions.append('ARV range entered by the user; independently validate it against closed sales.')
    arv = {k:number(arv_data.get(k), 'arv.'+k, missing) for k in ['low','base','high']}
    repair_data = data.get('repairs') or {}
    if not isinstance(repair_data, dict): raise ValueError('Repairs need low, base, and high values.')
    items = data.get('repairItems') or []
    if items and not repair_data:
        if not isinstance(items, list) or len(items) > 100: raise ValueError('Use at most 100 repair line items.')
        totals = {k:Decimal(0) for k in ['low','base','high']}
        for i, item in enumerate(items):
            for k in totals:
                value = number(item.get(k), 'repairItems.'+str(i)+'.'+k, missing)
                if value is not None: totals[k] += value
        if not any(m.startswith('repairItems.') for m in missing): repair_data = totals
    repairs = {k:number(repair_data.get(k), 'repairs.'+k, missing) for k in ['low','base','high']}
    for name, values in [('ARV',arv),('Repairs',repairs)]:
        if all(v is not None for v in values.values()) and not values['low'] <= values['base'] <= values['high']: raise ValueError(name+' must satisfy low <= base <= high.')
    if any(v == 0 for v in arv.values()): raise ValueError('ARV must be greater than zero.')
    fields = ['holdingCosts','acquisitionFixed','resaleFixed','investorProfit','assignmentFee','wholesalerExpenses']
    values = {k:number(data.get(k),k,missing) for k in fields}
    rates = {k:number(data.get(k),k,missing,percent=True) for k in ['acquisitionPercent','resalePercent']}
    seller_price = number(data.get('sellerPrice'), 'sellerPrice', [])
    asking = number(data.get('askingPrice'), 'askingPrice', [])
    if not data.get('address'): missing.append('address')
    if len(usable) < 3: risks.append('Fewer than three supported, recent, user-verified closed comps; ARV is not well corroborated.')
    if not data.get('repairQuoteSource'): risks.append('Repairs lack a documented contractor quote.')
    if not data.get('titleReviewed'): risks.append('Title, liens and assignability have not been reviewed.')
    if not data.get('expenseSource'): risks.append('Holding and transaction expense estimates lack a source.')
    if not data.get('buyerPriceVerified'): risks.append('Investor purchase price is a model estimate, not a committed buyer price.')
    assumptions.append('All values are user-supplied or derived from user-verified records. No live property data was fetched.')
    scenarios = []
    financial_missing = [m for m in missing if m != 'address']
    if not financial_missing:
        for label, av, rep in [('conservative',arv['low'],repairs['high']),('moderate',arv['base'],repairs['base']),('optimistic',arv['high'],repairs['low'])]:
            resale_cost = av*rates['resalePercent']/100 + values['resaleFixed']
            numerator = av-rep-values['holdingCosts']-values['acquisitionFixed']-resale_cost-values['investorProfit']
            investor = max(Decimal(0), numerator/(1+rates['acquisitionPercent']/100))
            maximum = investor-values['assignmentFee']-values['wholesalerExpenses']
            spread = investor-seller_price if seller_price is not None else None
            net = spread-values['wholesalerExpenses'] if spread is not None else None
            scenarios.append({'name':label,'arv':money(av),'repairs':money(rep),'holdingCosts':money(values['holdingCosts']),'resaleCosts':money(resale_cost),'acquisitionCosts':money(values['acquisitionFixed']+investor*rates['acquisitionPercent']/100),'investorProfit':money(values['investorProfit']),'investorPurchasePrice':money(investor),'maximumSellerOffer':money(maximum),'targetAssignmentFee':money(values['assignmentFee']),'wholesalerExpenses':money(values['wholesalerExpenses']),'grossSpreadAtSellerPrice':money(spread),'netProfitAtSellerPriceBeforeTaxes':money(net),'netAtMaximumOfferBeforeTaxes':money(values['assignmentFee'])})
    base = scenarios[1] if scenarios else None
    # This is input/evidence coverage, explicitly not a probability of closing or profiting.
    complete = max(0, 14-len(financial_missing))
    coverage = min(100, round(complete/14*55 + min(len(usable),3)*8 + sum(bool(data.get(k)) for k in ['repairQuoteSource','titleReviewed','expenseSource','buyerPriceVerified'])*5.25))
    recommendation = 'investigate'
    if base:
        if Decimal(base['maximumSellerOffer']) <= 0 or (seller_price is not None and Decimal(scenarios[2]['maximumSellerOffer']) < seller_price): recommendation = 'reject'
        elif not risks and not missing and seller_price is not None and seller_price <= Decimal(scenarios[0]['maximumSellerOffer']): recommendation = 'pursue'
    return {'formulaVersion':VERSION,'address':data.get('address') or None,'askingPrice':money(asking),'sellerPrice':money(seller_price),'arv':{k:money(v) for k,v in arv.items()},'repairs':{k:money(v) for k,v in repairs.items()},'supportingComps':usable,'excludedComps':excluded,'scenarios':scenarios,'maximumSellerOffer':base['maximumSellerOffer'] if base else None,'targetAssignmentFee':money(values['assignmentFee']),'expectedNetProfitBeforeTaxes':base['netProfitAtSellerPriceBeforeTaxes'] if base else None,'missing':missing+([] if seller_price is not None else ['sellerPrice (needed to estimate actual assignment income)']),'risks':risks,'assumptions':assumptions,'confidence':{'score':coverage,'meaning':'Input and evidence coverage, not a probability of profit.','explanation':f'{len(usable)} supported closed comps; {len(financial_missing)} missing financial inputs; {len(risks)} unresolved evidence checks.'},'recommendation':recommendation,'formulas':{'investorPurchasePrice':'(ARV - repairs - holding - acquisitionFixed - resaleFixed - ARV × resalePercent/100 - investorProfit) / (1 + acquisitionPercent/100)','maximumSellerOffer':'investorPurchasePrice - targetAssignmentFee - wholesalerExpenses','netAtSellerPrice':'investorPurchasePrice - sellerPrice - wholesalerExpenses','feeMeaning':'The target assignment fee is the desired net spread after the listed wholesaler expenses in this MAO formula. Gross assignment proceeds must also cover those expenses.'}}

if __name__ == '__main__':
    try:
        raw = sys.stdin.read(2*1024*1024)
        payload = json.loads(raw)
        if payload.get('operation') == 'compare':
            gaps = []
            received = number(payload.get('actualAssignmentReceived'), 'actualAssignmentReceived', gaps)
            expenses = number(payload.get('actualWholesalerExpenses'), 'actualWholesalerExpenses', gaps)
            predicted = payload.get('predictedNet')
            predicted = Decimal(str(predicted)) if predicted not in (None, '') else None
            if predicted is not None and not predicted.is_finite(): raise ValueError('Predicted net must be finite.')
            actual = received-expenses if received is not None and expenses is not None else None
            delta = actual-predicted if actual is not None and predicted is not None else None
            result = {'predictedNet':money(predicted),'actualNet':money(actual),'difference':money(delta),'missing':gaps,'explanation':('Actual net income before taxes was '+money(actual)+'. '+('Difference from predicted net: '+money(delta)+'.' if delta is not None else 'No comparable predicted net was recorded.')) if actual is not None else 'Actual proceeds or expenses are missing; no profit comparison was invented.'}
        else:
            result = analyze(payload)
        print(json.dumps({'ok':True,'result':result},allow_nan=False))
    except (ValueError, TypeError, KeyError, InvalidOperation) as error:
        print(json.dumps({'ok':False,'error':str(error)}))
        sys.exit(2)
