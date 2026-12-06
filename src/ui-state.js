import {normalizeCode, validName} from './protocol.js';

export function callDuration(milliseconds) {
  const seconds=Math.max(0,Math.floor((Number.isFinite(milliseconds)?milliseconds:0)/1000));
  const pad=value=>String(value).padStart(2,'0');
  return seconds>=3600?Math.floor(seconds/3600)+':'+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60):pad(Math.floor(seconds/60))+':'+pad(seconds%60);
}
export function participantLabel(count) {
  return count+' '+(count===1?'участник':count>=2 && count<=4?'участника':'участников');
}
export function parseContacts(serialized) {
  try {
    const list=JSON.parse(serialized);
    if(!Array.isArray(list))return [];
    const result=[];
    for(const entry of list.slice(0,100)){
      try {
        const name=validName(entry?.name),code=normalizeCode(entry?.code);
        if(!result.some(contact=>contact.code===code))result.push({name,code});
      }catch{}
    }
    return result;
  }catch{return [];}
}
export function saveContact(contacts,name,code) {
  const contact={name:validName(name),code:normalizeCode(code)};
  return [...contacts.filter(item=>item.code!==contact.code),contact].slice(-100);
}
