import type { ComponentPropsWithoutRef } from 'react'

import { SyntaxHighlighter } from '@/components/chat/shiki-highlighter'

const Pre = (props: ComponentPropsWithoutRef<'pre'>) => <pre {...props} />
const Code = (props: ComponentPropsWithoutRef<'code'>) => <code {...props} />
const COMPONENTS = { Pre, Code }

/** Incoming diagram fences stay readable without loading resources named by the sender. */
export function MatrixRichCode({ language, text }: { language: string | null; text: string }) {
  return <SyntaxHighlighter code={text} components={COMPONENTS} language={language ?? ''} />
}
