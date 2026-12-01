import { QUALITY } from './utilities.js';
export function wireUI({ clip, mats, shells, truths, lines }) {
  const $ = (id) => document.getElementById(id);
  $('clip').oninput = (e) => { clip.constant = +e.target.value; };
  $('opacity').oninput = (e) => mats.forEach((m) => { m.opacity = +e.target.value; });
  $('shells').onchange = (e) => shells.forEach((s) => { s.visible = e.target.checked; });
  $('truth').onchange = (e) => truths.forEach((t) => { t.visible = e.target.checked; });
  $('legend').innerHTML = lines.map((l) =>
    `<div><i style="background:#${l.color.toString(16).padStart(6, '0')}"></i>${l.name} - ${QUALITY[l.quality].label}</div>`).join('') +
    '<div><i style="background:#ffc107"></i>Records silent (yellow patch)</div>';
}
