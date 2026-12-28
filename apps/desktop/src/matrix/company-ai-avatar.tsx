import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'

export function CompanyAIAvatar({
  className,
  name,
  principal
}: {
  className: string
  name: string
  principal: string
}) {
  return (
    <AtumAssistantAvatar
      className={className}
      id={principal}
      name={name}
      rosterAvatar
    />
  )
}
