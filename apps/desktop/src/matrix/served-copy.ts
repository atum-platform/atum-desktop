/** The locked C0 strings of REQ-MULTIMAC-T3-FAILOVER-01, word for word. Other languages have no approved copy yet. */
const COPY = {
  en: {
    served_on_mac: 'Answered on {macName}',
    served_on_mac_a11y: 'This reply was answered on {macName}'
  },
  vi: {
    served_on_mac: 'Trả lời trên {macName}',
    served_on_mac_a11y: 'Câu trả lời này được xử lý trên {macName}'
  }
} as const

export function servedCopy(locale: string, macName: string): { line: string; a11y: string } {
  const words = locale === 'vi' ? COPY.vi : COPY.en
  const fill = (template: string) => template.replace('{macName}', () => macName)

  return { line: fill(words.served_on_mac), a11y: fill(words.served_on_mac_a11y) }
}
