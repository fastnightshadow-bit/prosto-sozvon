export function createCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
}

export function normalizeCode(value) {
  if (typeof value !== 'string') throw new Error('Вставьте код комнаты.');
  const code = value.trim().replace(/[\s-]/g,'').toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(code)) throw new Error('В коде должно быть 32 символа. Скопируйте его целиком у друга.');
  return code;
}

export const formatCode = code => code.toUpperCase().match(/.{1,8}/g)?.join('-') || '';

export function validName(value) {
  if(typeof value!=='string' || !value.trim() || value.trim().length>24) throw new Error('Введите имя — от 1 до 24 символов.');
  return value.trim();
}

export function validMember(p) {
  return p && typeof p.id==='string' && /^sozvon-[a-f0-9]{32}$/.test(p.id)
    && typeof p.name==='string' && p.name===p.name.trim() && p.name.length>0 && p.name.length<=24 && typeof p.muted==='boolean';
}

export function validRoster(list,hostId) {
  return Array.isArray(list) && list.length>0 && list.length<=8 && list.every(validMember)
    && list[0].id===hostId && new Set(list.map(p=>p.id)).size===list.length;
}

export class RoomDirectory {
  constructor(host,limit=8) {
    if(!validMember(host)) throw new Error('Некорректный участник.');
    this.members=new Map([[host.id,{...host}]]); this.limit=limit;
  }
  add(member) {
    if(!validMember(member) || this.members.has(member.id)) throw new Error('Некорректный или повторный участник.');
    if(this.members.size>=this.limit) throw new Error('Комната полна: максимум 8 участников.');
    this.members.set(member.id,{...member});
  }
  update(id,patch) {
    const member=this.members.get(id);
    if(member && typeof patch?.muted==='boolean') member.muted=patch.muted;
  }
  remove(id) { this.members.delete(id); }
  snapshot() { return Array.from(this.members.values(),p=>({...p})); }
}
