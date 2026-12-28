import {
  type ChangeEvent,
  type ComponentPropsWithoutRef,
  createContext,
  type CSSProperties,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useSyncExternalStore
} from 'react'

export interface MatrixComposerController {
  getText(): string
  getState(): { text: string }
  setText(next: string): void
  subscribe(listener: () => void): () => void
  submit(): void
  isDisabled(): boolean
}

const MatrixComposerContext = createContext<MatrixComposerController | null>(null)

export interface MatrixComposerProviderProps {
  children: ReactNode
  controllerRef?: MutableRefObject<MatrixComposerController | null>
  initialText?: string
  isDisabled?: boolean
  isRunning?: boolean
  onSubmit: (text: string) => void | Promise<void>
}

export function MatrixComposerProvider({
  children,
  controllerRef,
  initialText = '',
  isDisabled = false,
  isRunning = false,
  onSubmit
}: MatrixComposerProviderProps) {
  const textRef = useRef(initialText)
  const listenersRef = useRef<Set<() => void>>(new Set())
  const disabledRef = useRef(isDisabled)
  const runningRef = useRef(isRunning)
  const onSubmitRef = useRef(onSubmit)

  disabledRef.current = isDisabled
  runningRef.current = isRunning
  onSubmitRef.current = onSubmit

  const controllerInstanceRef = useRef<MatrixComposerController | null>(null)

  if (!controllerInstanceRef.current) {
    const notify = () => {
      for (const listener of listenersRef.current) {
        listener()
      }
    }

    controllerInstanceRef.current = {
      getText: () => textRef.current,
      getState: () => ({ text: textRef.current }),
      setText: (next: string) => {
        if (textRef.current === next) {
          return
        }

        textRef.current = next
        notify()
      },
      subscribe: listener => {
        listenersRef.current.add(listener)

        return () => {
          listenersRef.current.delete(listener)
        }
      },
      submit: () => {
        if (disabledRef.current || runningRef.current) {
          return
        }

        const current = textRef.current

        if (!current.trim()) {
          return
        }

        textRef.current = ''
        notify()
        void onSubmitRef.current(current)
      },
      isDisabled: () => disabledRef.current
    }
  }

  const controller = controllerInstanceRef.current

  if (controllerRef) {
    controllerRef.current = controller
  }

  useLayoutEffect(() => {
    if (!controllerRef) {
      return
    }

    controllerRef.current = controller

    return () => {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
    }
  }, [controller, controllerRef])

  return <MatrixComposerContext.Provider value={controller}>{children}</MatrixComposerContext.Provider>
}

export function useMatrixComposerController(): MatrixComposerController {
  const controller = useContext(MatrixComposerContext)

  if (!controller) {
    throw new Error('MatrixComposerProvider is missing')
  }

  return controller
}

export function useMatrixComposerText(): string {
  const controller = useMatrixComposerController()

  return useSyncExternalStore(controller.subscribe, controller.getText, controller.getText)
}

export function useMatrixComposerHasText(): boolean {
  const controller = useMatrixComposerController()
  const getHasText = useCallback(() => controller.getText().trim().length > 0, [controller])

  return useSyncExternalStore(controller.subscribe, getHasText, getHasText)
}

export function MatrixComposerForm({
  children,
  onSubmit,
  ...props
}: ComponentPropsWithoutRef<'form'>) {
  const controller = useMatrixComposerController()

  return (
    <form
      {...props}
      onSubmit={event => {
        event.preventDefault()
        controller.submit()
        onSubmit?.(event)
      }}
    >
      {children}
    </form>
  )
}

const SUPPORTS_FIELD_SIZING =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content')

const AUTO_GROW_STYLE: CSSProperties = SUPPORTS_FIELD_SIZING
  ? ({ fieldSizing: 'content' } as CSSProperties)
  : {}

export interface MatrixComposerInputProps extends Omit<ComponentPropsWithoutRef<'textarea'>, 'value'> {
  ref?: Ref<HTMLTextAreaElement>
  submitMode?: 'enter' | 'none'
}

export function MatrixComposerInput({
  onChange,
  onKeyDown,
  ref,
  rows = 1,
  style,
  submitMode = 'enter',
  ...props
}: MatrixComposerInputProps) {
  const controller = useMatrixComposerController()
  const value = useMatrixComposerText()
  const localRef = useRef<HTMLTextAreaElement | null>(null)

  const setRefs = useCallback(
    (node: HTMLTextAreaElement | null) => {
      localRef.current = node

      if (typeof ref === 'function') {
        ref(node)
      } else if (ref) {
        ;(ref as MutableRefObject<HTMLTextAreaElement | null>).current = node
      }
    },
    [ref]
  )

  useLayoutEffect(() => {
    if (SUPPORTS_FIELD_SIZING) {
      return
    }

    const el = localRef.current

    if (!el) {
      return
    }

    el.style.height = 'auto'

    if (el.scrollHeight > 0) {
      el.style.height = `${el.scrollHeight}px`
    }
  }, [value])

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    controller.setText(event.currentTarget.value)
    onChange?.(event)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(event)

    if (
      !event.defaultPrevented &&
      submitMode === 'enter' &&
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      controller.submit()
    }
  }

  return (
    <textarea
      {...props}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      ref={setRefs}
      rows={rows}
      style={style ? { ...AUTO_GROW_STYLE, ...style } : AUTO_GROW_STYLE}
      value={value}
    />
  )
}
