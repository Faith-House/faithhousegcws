const NS='http://www.w3.org/2000/svg';
const paths={
  dashboard:['M3 3h7v7H3z','M14 3h7v7h-7z','M3 14h7v7H3z','M14 14h7v7h-7z'],
  leads:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M16 3a4 4 0 0 1 0 8','M22 21v-2a4 4 0 0 0-3-3.87','M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0'],
  home:['M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z'],
  book:['M4 3h16v18H4z','M8 7h8','M8 11h8','M8 15h5'],
  chat:['M21 11a8 8 0 0 1-8 8H6l-4 3 1-7a8 8 0 1 1 18-4','M7 10h9','M7 14h6'],
  buyers:['M4 7h16v13H4z','M8 7V4h8v3','M4 12h16','M10 12v3h4v-3'],
  mail:['M3 5h18v14H3z','m3 6 9 7 9-7'],
  shield:['m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6z','m8 12 3 3 5-6'],
  learn:['m12 3-10 6 10 6 10-6z','M6 12v6l6 3 6-3v-6','M22 9v7'],
  activity:['M3 12h4l3-8 4 16 3-8h4'],
  settings:['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8','M10 2h4l1 3 3 1 3 3-2 3 2 3-3 3-3 1-1 3h-4l-1-3-3-1-3-3 2-3-2-3 3-3 3-1z'],
  calendar:['M4 5h16v16H4z','M8 3v4','M16 3v4','M4 10h16','M8 14h2','M14 14h2'],
  eye:['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12','M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'],
  trend:['M3 17 9 11l4 4 8-10','M15 5h6v6'],
  clock:['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0','M12 7v5l3 2'],
  spark:['m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z'],
  check:['m5 12 4 4 10-10'],
  arrow:['M5 12h14','m14 7 5 5-5 5']
};
export function atlasIcon(name,cls='') {
  const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('fill','none');s.setAttribute('stroke','currentColor');s.setAttribute('stroke-width','1.5');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');s.setAttribute('aria-hidden','true');s.classList.add('atlas-icon');if(cls)s.classList.add(cls);
  for(const d of paths[name]||paths.spark){const p=document.createElementNS(NS,'path');p.setAttribute('d',d);s.append(p);}return s;
}
export function atlasCore(size='') {
  const core=document.createElement('div');core.className='intelligence-core '+size;core.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++){const ring=document.createElement('i');ring.className='core-ring ring-'+i;core.append(ring);}
  const face=document.createElement('span');face.className='core-face';const visor=document.createElement('span');visor.className='core-visor';for(let i=0;i<2;i++)visor.append(document.createElement('i'));face.append(visor);core.append(face);return core;
}
export function propertyIllustration(index=0) {
  const s=document.createElementNS(NS,'svg');s.setAttribute('viewBox','0 0 320 155');s.setAttribute('aria-hidden','true');s.classList.add('property-illustration');
  const shapes=[['M30 123 30 68 114 26 182 58 182 125','M114 26v85','M182 58 267 39 292 59v67','M30 68 114 111 182 81','M49 80v31l47 24v-31','M201 71v34l72-12V60','M15 130h295'],['M33 125V66l76-38 76 38v59','M109 28v97','M185 67h101v58','M49 76h43v34H49z','M127 76h41v34h-41z','M205 83h61v27h-61z','M18 132h285'],['M24 125V61l92-23 96 23v64','M116 38v87','M212 72h83v53','M42 76l56-14v43l-56 14z','M135 65l57 13v41l-57-13z','M230 86h47v27h-47z','M12 134h297']];
  for(const d of shapes[index%3]){const p=document.createElementNS(NS,'path');p.setAttribute('d',d);p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','1.2');s.append(p);}return s;
}
