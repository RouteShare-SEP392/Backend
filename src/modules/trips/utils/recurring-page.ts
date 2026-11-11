import { BadRequestException } from '@nestjs/common';
export function recurringPageInput(scope:string,first:number,after?:string):{first:number;cursor:[string,string]|null} {
  if(!Number.isInteger(first)||first<1||first>50)throw new BadRequestException('Giới hạn phân trang từ 1 đến 50.');
  if(!after)return {first,cursor:null};
  try {
    const parsed=JSON.parse(Buffer.from(after,'base64url').toString());
    if(!Array.isArray(parsed)||parsed.length!==3||parsed[0]!==scope||typeof parsed[1]!=='string'||!Number.isFinite(Date.parse(parsed[1]))||
      typeof parsed[2]!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed[2]))throw new Error();
    return {first,cursor:[parsed[1],parsed[2]]};
  } catch {throw new BadRequestException('Vị trí phân trang không thuộc danh sách hiện tại.');}
}
export function recurringPage<T extends {id:string;cursor_time:string}>(rows:T[],first:number,scope:string) {
  const selected=rows.slice(0,first),last=selected.at(-1);
  return {items:selected.map(({cursor_time,...row})=>row),hasNextPage:rows.length>first,
    endCursor:last?Buffer.from(JSON.stringify([scope,last.cursor_time,last.id])).toString('base64url'):null};
}
