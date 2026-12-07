import { BadRequestException, ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { CONDUCT_TOPICS } from '../conduct-policy';
import { ConductRule, SaveConductRuleInput } from '../conduct.dto';

export async function catalog(manager: EntityManager, includeInactive = false) {
  const rows: (ConductRule & {topicId:string})[] = await manager.query(
    'SELECT *, topic_id AS "topicId" FROM conduct_rules WHERE active OR $1 ORDER BY ordinal', [includeInactive]);
  return CONDUCT_TOPICS.map(({id,label}) => ({ id,label,
    rules: rows.filter(r => r.topicId === id).map(r => ({...r,topicLabel:label})) }));
}

export async function saveRule(manager: EntityManager, actor: string, input: SaveConductRuleInput) {
  const topic = CONDUCT_TOPICS.find(t => t.id === input.topicId);
  const {code,role,points,active,expectedVersion} = input;
  const title = input.title.trim(), guidance = input.guidance.trim(), reason = input.reason.trim();
  if (!topic || !title || !guidance || !reason ||
      !code.startsWith(role === 'BOTH' ? 'S' : role[0])) {
    throw new BadRequestException('Kiểm tra mã, vai trò và nội dung quy tắc.');
  }
  // Identity and subject remain fixed so old decisions keep their classification.
  const values = [code,topic.id,role,title,guidance,points,active];
  const [rule] = expectedVersion === 0
    ? await manager.query(`INSERT INTO conduct_rules(code,topic_id,role,title,guidance,points,active)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *`,values)
    : await manager.query(`WITH changed AS (
        UPDATE conduct_rules SET title=$4,guidance=$5,points=$6,active=$7,version=version+1
        WHERE code=$1 AND topic_id=$2 AND role=$3 AND version=$8 RETURNING *)
        SELECT * FROM changed`,[...values,expectedVersion]);
  if (!rule) throw new ConflictException('Mã đã tồn tại hoặc quy tắc đã thay đổi. Vui lòng tải lại.');
  await manager.query('INSERT INTO conduct_rule_changes(code,version,admin_id,reason,snapshot) VALUES($1,$2,$3,$4,$5)',
    [code,rule.version,actor,reason,rule]);
  return {...rule,topicLabel:topic.label};
}
