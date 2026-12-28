import { type ComponentPropsWithoutRef, lazy, Suspense } from 'react'

const LazySyntaxHighlighter = lazy(() =>
  import('@/components/chat/shiki-highlighter').then(module => ({ default: module.SyntaxHighlighter }))
)

const Pre = (props: ComponentPropsWithoutRef<'pre'>) => <pre {...props} />
const Code = (props: ComponentPropsWithoutRef<'code'>) => <code {...props} />
const COMPONENTS = { Pre, Code }

/** Incoming diagram fences stay readable without loading resources named by the sender. */
export function MatrixRichCode({ language, text }: { language: string | null; text: string }) {
  return (
    <Suspense
      fallback={
        <div className="matrix-rich-pre">
          {language && <div className="matrix-rich-pre-language">{language}</div>}
          <pre>
            <code>{text}</code>
          </pre>
        </div>
      }
    >
      <LazySyntaxHighlighter code={text} components={COMPONENTS} language={language ?? ''} />
    </Suspense>
  )
}
