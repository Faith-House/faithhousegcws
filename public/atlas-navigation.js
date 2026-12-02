export function jarvisReturnUrl({profileId='',room='living-room'}={}) {
  const params=new URLSearchParams();if(profileId)params.set('profileId',profileId);params.set('room',room);return '/dashboard?'+params;
}
export function isJarvisReturnCommand(value) {
  const q=String(value||'').trim().replace(/[.!?]+$/,'').replace(/^(?:hey\s+)?(?:jarvis|atlas)[,\s:]+/i,'').replace(/^please\s+/i,'');
  return /^(?:(?:go|take me|switch)\s+(?:back\s+)?to\s+jarvis(?:\s+dashboard)?|(?:go\s+)?back(?:\s+to\s+jarvis)?|return(?:\s+(?:me\s+)?to\s+jarvis)?|(?:open|show)\s+jarvis(?:\s+dashboard)?|(?:close|exit|leave)\s+atlas)$/i.test(q);
}
