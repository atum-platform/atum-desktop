/** Public descriptor accepted by the Python training gateway. */
export interface AtumExecutionTask {
  task_id: string
  assistant_id: string
  assistant_identity_id: string
  conversation_id: string
  skill_id: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) { throw new Error('invalid_response:hiring') }
  return value as Record<string, unknown>
}
const string = (value: unknown, max = 256): string => {
  if (typeof value !== 'string' || !value || value.length > max) { throw new Error('invalid_response:hiring') }
  return value
}
const uuid = (value: unknown): string => {
  const id = string(value)
  if (!UUID.test(id)) { throw new Error('invalid_response:hiring_identity') }
  return id
}

export function parseExecutionTask(value: unknown): AtumExecutionTask {
  const row = object(value)
  const conversation = string(row.conversation_id)
  const skill = row.skill_id === null ? null : string(row.skill_id, 128)
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u.test(conversation) ||
    (skill !== null && !/^[a-z0-9][a-z0-9/_-]{0,127}$/u.test(skill))) { throw new Error('invalid_response:execution_task') }
  return { task_id: uuid(row.task_id), assistant_id: uuid(row.assistant_id), assistant_identity_id: uuid(row.assistant_identity_id),
    conversation_id: conversation, skill_id: skill }
}
