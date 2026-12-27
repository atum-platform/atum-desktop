'use client'

import ShikiHighlighter from 'react-shiki'

export interface ShikiHighlighterEngineProps {
  code: string
  colorReplacements: Record<string, Record<string, string>>
  language: string
  theme: { readonly dark: string; readonly light: string }
}

export default function ShikiHighlighterEngine({
  code,
  colorReplacements,
  language,
  theme
}: ShikiHighlighterEngineProps) {
  return (
    <ShikiHighlighter
      addDefaultStyles={false}
      as="div"
      colorReplacements={colorReplacements}
      defaultColor="light-dark()"
      delay={120}
      language={language}
      showLanguage={false}
      theme={theme}
    >
      {code}
    </ShikiHighlighter>
  )
}
