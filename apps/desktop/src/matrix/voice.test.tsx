import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ComposerSurface } from '@/app/chat/composer/composer-surface'
import { I18nProvider } from '@/i18n'
import { stopVoicePlayback } from '@/lib/voice-playback-engine'
import { $voicePlayback } from '@/store/voice-playback'

import type { MatrixUiBridge } from '../../shared/matrix'
import type { MatrixVoiceBridge } from '../../shared/matrix-voice'

import { MatrixReadAloud, MatrixVoiceDictation } from './voice'

const recorder = vi.hoisted(() => ({
  start: vi.fn(async (): Promise<void> => undefined),
  stop: vi.fn(),
  cancel: vi.fn()
}))

const draft = vi.hoisted(() => ({ text: 'existing', setText: vi.fn() }))
vi.mock('@/app/chat/composer/hooks/use-mic-recorder', () => ({
  useMicRecorder: () => ({ handle: recorder, level: 0, recording: false })
}))
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ composer: () => ({ setText: draft.setText }) }),
  useComposerRuntime: () => ({ getState: () => ({ text: draft.text }) })
}))

const created: TestAudio[] = []

class TestAudio extends EventTarget {
  src: string
  paused = false
  constructor(src: string) {
    super()
    this.src = src
    created.push(this)
  }
  play() {
    return Promise.resolve()
  }
  pause() {
    this.paused = true
  }
  load() {}
}

function fixture(overrides: Partial<MatrixVoiceBridge> = {}) {
  const bridge = {
    settings: vi.fn(async () => ({
      sttEnabled: true,
      sttProvider: 'local',
      ttsProvider: 'edge',
      maxRecordingSeconds: 120
    })),
    microphone: vi.fn(async () => true),
    transcribe: vi.fn(async () => 'dictated text'),
    speak: vi.fn(async () => ({ data_url: 'data:audio/mpeg;base64,AQID', mime_type: 'audio/mpeg' })),
    ...overrides
  }

  const command = vi.fn()
  window.atumMatrix = { voice: bridge, command } as unknown as MatrixUiBridge
  const fail = vi.fn()

  const view = (disabled = false) => (
    <I18nProvider configClient={null} initialLocale="en">
      <MatrixVoiceDictation disabled={disabled} fail={fail} roomId="!room:test" />
    </I18nProvider>
  )

  return { bridge, command, fail, view }
}

beforeEach(() => {
  recorder.start.mockReset().mockResolvedValue(undefined)
  recorder.stop
    .mockReset()
    .mockResolvedValue({
      audio: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }),
      durationMs: 1000,
      heardSpeech: true
    })
  recorder.cancel.mockClear()
  draft.text = 'existing'
  draft.setText.mockClear()
  created.length = 0
  vi.stubGlobal('Audio', TestAudio)
})

afterEach(() => {
  cleanup()
  stopVoicePlayback()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('Matrix explicit dictation', () => {
  it('captures only on click, reuses audio conversion and appends to the latest draft without sending', async () => {
    let resolve: (text: string) => void = () => undefined

    const transcribe = vi.fn(
      () =>
        new Promise<string>(done => {
          resolve = done
        })
    )

    const f = fixture({ transcribe })
    render(f.view())
    expect(recorder.start).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }))
    await waitFor(() =>
      expect(transcribe).toHaveBeenCalledExactlyOnceWith('!room:test', 'data:audio/webm;base64,AQID', 'audio/webm')
    )
    // The microphone stopped before transcription: it is released while the transcript is pending.
    expect(vi.mocked(f.bridge.microphone).mock.calls).toEqual([['!room:test'], ['!room:test', 'release']])
    draft.text = 'typed while transcribing'
    await act(async () => resolve('  dictated text  '))
    expect(draft.setText).toHaveBeenCalledExactlyOnceWith('typed while transcribing dictated text')
    expect(f.command).not.toHaveBeenCalled()
    expect(f.fail).not.toHaveBeenCalled()
    // Consent once, then the finished capture is released to main (a call may start again).
    expect(vi.mocked(f.bridge.microphone).mock.calls).toEqual([['!room:test'], ['!room:test', 'release']])
  })

  it('releases a granted capture when the dictation is unmounted mid-recording, and never a refused one', async () => {
    const f = fixture()
    const view = render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    await screen.findByRole('button', { name: 'Stop dictation' })
    view.unmount()
    expect(vi.mocked(f.bridge.microphone).mock.calls).toEqual([['!room:test'], ['!room:test', 'release']])

    const refused = fixture({ microphone: vi.fn(async () => false) })
    render(refused.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    await waitFor(() => expect(refused.bridge.microphone).toHaveBeenCalledTimes(1))
    expect(vi.mocked(refused.bridge.microphone).mock.calls).toEqual([['!room:test']])
  })

  it.each(['unmounted', 'disabled'] as const)(
    'releases a grant that arrives after the dictation was %s, for that room',
    async how => {
      let grant: (value: boolean) => void = () => undefined

      const microphone = vi.fn(
        () =>
          new Promise<boolean>(done => {
            grant = done
          })
      )

      const f = fixture({ microphone })
      const view = render(f.view())
      fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
      await waitFor(() => expect(microphone).toHaveBeenCalledTimes(1))

      if (how === 'unmounted') {
        view.unmount()
      } else {
        view.rerender(f.view(true))
      }

      await act(async () => grant(true))
      await waitFor(() => expect(microphone.mock.calls).toEqual([['!room:test'], ['!room:test', 'release']]))
      expect(recorder.start).not.toHaveBeenCalled()
    }
  )

  it('a late grant for a superseded attempt never clears the newer attempt\'s grant', async () => {
    const grants: ((value: boolean) => void)[] = []

    const microphone = vi.fn(
      () =>
        new Promise<boolean>(done => {
          grants.push(done)
        })
    )

    const f = fixture({ microphone })
    const view = render(f.view())

    // Attempt 1 waits on its grant; dictation is disabled and re-enabled meanwhile.
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    await waitFor(() => expect(microphone).toHaveBeenCalledTimes(1))
    view.rerender(f.view(true))
    view.rerender(f.view(false))

    // Attempt 2 is granted and records.
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    await waitFor(() => expect(microphone).toHaveBeenCalledTimes(2))
    await act(async () => grants[1]!(true))
    await screen.findByRole('button', { name: 'Stop dictation' })

    // Attempt 1's late grant is released on its own, leaving attempt 2's grant held.
    await act(async () => grants[0]!(true))
    expect(microphone.mock.calls).toEqual([['!room:test'], ['!room:test'], ['!room:test', 'release']])

    // Attempt 2 still releases its own grant when it stops.
    fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }))
    await waitFor(() =>
      expect(microphone.mock.calls).toEqual([
        ['!room:test'],
        ['!room:test'],
        ['!room:test', 'release'],
        ['!room:test', 'release']
      ])
    )
  })

  it('preserves the draft on silence and gives localized feedback', async () => {
    const f = fixture({ transcribe: vi.fn(async () => '') })
    render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }))
    expect(await screen.findByText('No speech detected')).toBeTruthy()
    expect(draft.setText).not.toHaveBeenCalled()
  })

  it('does not request microphone access when effective STT is disabled', async () => {
    const f = fixture({
      settings: vi.fn(async () => ({
        sttEnabled: false,
        sttProvider: 'local',
        ttsProvider: 'edge',
        maxRecordingSeconds: 120
      }))
    })

    render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    expect(await screen.findByText('Configure speech-to-text to use voice mode.')).toBeTruthy()
    expect(f.bridge.microphone).not.toHaveBeenCalled()
    expect(recorder.start).not.toHaveBeenCalled()
  })

  it('shows its notice above the footer row, never inside it, so the picker and mic keep their place', async () => {
    // Regression (PR #348 Sol R1): in the shared footer the primary group does not shrink, so a notice rendered
    // inside it took its full text width and pushed the model chip and the mic out of the clipped composer.
    const f = fixture({
      settings: vi.fn(async () => ({
        sttEnabled: false,
        sttProvider: 'local',
        ttsProvider: 'edge',
        maxRecordingSeconds: 120
      }))
    })

    const { container } = render(
      <I18nProvider configClient={null} initialLocale="vi">
        <ComposerSurface
          actions={<MatrixVoiceDictation disabled={false} fail={f.fail} roomId="!room:test" />}
          controls={<button type="button">Model</button>}
          input={<textarea aria-label="Message" />}
          recipe="t3"
        />
      </I18nProvider>
    )

    const footer = container.querySelector('[data-slot="composer-footer"]')!
    const feedback = container.querySelector('[data-slot="composer-feedback"]')!
    const mic = footer.querySelector('[data-matrix-voice-dictation] button')!
    fireEvent.click(mic)
    const notice = await screen.findByText(/chuyển giọng nói thành văn bản/u)

    expect(footer.contains(notice)).toBe(false)
    expect(feedback.contains(notice)).toBe(true)
    // The slot sits above the row, and the row still holds only its controls.
    expect(feedback.compareDocumentPosition(footer)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(footer.querySelector('[data-slot="composer-primary"]')?.textContent).toBe('')
    expect(footer.contains(mic)).toBe(true)
  })

  it('keeps the composer usable after native permission denial or provider failure', async () => {
    const f = fixture({ microphone: vi.fn(async () => false) })
    render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    expect(await screen.findByText('Microphone access denied.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Voice dictation' }).hasAttribute('disabled')).toBe(false)
    expect(recorder.start).not.toHaveBeenCalled()
  })

  it('drops a late transcript after account/room unmount, with no draft write or late error', async () => {
    let resolve: (text: string) => void = () => undefined

    const transcribe = vi.fn(
      () =>
        new Promise<string>(done => {
          resolve = done
        })
    )

    const f = fixture({ transcribe })
    const result = render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }))
    await waitFor(() => expect(transcribe).toHaveBeenCalledOnce())
    result.unmount()
    await act(async () => resolve('stale transcript'))
    expect(draft.setText).not.toHaveBeenCalled()
    expect(f.fail).not.toHaveBeenCalled()
  })

  it('cancels again if getUserMedia/recorder start resolves after unmount', async () => {
    let resolve: () => void = () => undefined
    recorder.start.mockImplementationOnce(
      () =>
        new Promise<void>(done => {
          resolve = done
        })
    )
    const f = fixture()
    const result = render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    await waitFor(() => expect(recorder.start).toHaveBeenCalledOnce())
    result.unmount()
    const cleanupCalls = recorder.cancel.mock.calls.length
    await act(async () => resolve())
    expect(recorder.cancel.mock.calls.length).toBe(cleanupCalls + 1)
    expect(f.bridge.transcribe).not.toHaveBeenCalled()
  })

  it('cancels capture when the composer becomes disabled and bounds configured capture duration', async () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout')

    const f = fixture({
      settings: vi.fn(async () => ({
        sttEnabled: true,
        sttProvider: 'local',
        ttsProvider: 'edge',
        maxRecordingSeconds: 600
      }))
    })

    const result = render(f.view())
    fireEvent.click(screen.getByRole('button', { name: 'Voice dictation' }))
    await screen.findByRole('button', { name: 'Stop dictation' })
    expect(timeout.mock.calls.some(([, milliseconds]) => milliseconds === 120_000)).toBe(true)
    result.rerender(f.view(true))
    expect(recorder.cancel).toHaveBeenCalled()
    expect(f.bridge.transcribe).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Voice dictation' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('Matrix explicit read-aloud', () => {
  function read(overrides: Partial<MatrixVoiceBridge> = {}) {
    const f = fixture(overrides)

    const result = render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixReadAloud
          fail={f.fail}
          messageId="$message"
          roomId="!room:test"
          text="**Read** [this](https://example.test)"
        />
      </I18nProvider>
    )

    return { ...f, ...result }
  }

  it('uses sanitized text on the selected room route and permits immediate stop', async () => {
    const f = read()
    expect(f.bridge.speak).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    await waitFor(() => expect(created).toHaveLength(1))
    expect(f.bridge.speak).toHaveBeenCalledExactlyOnceWith('!room:test', 'Read this')
    fireEvent.click(screen.getByRole('button', { name: 'Stop reading' }))
    expect(created[0]!.paused).toBe(true)
    expect(created[0]!.src).toBe('')
    expect($voicePlayback.get().status).toBe('idle')
  })

  it('cancels preparing audio without playing a late native result', async () => {
    let resolve: (value: { data_url: string; mime_type: string }) => void = () => undefined
    read({
      speak: vi.fn(
        () =>
          new Promise<{ data_url: string; mime_type: string }>(done => {
            resolve = done
          })
      )
    })
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Stop reading' }))
    await act(async () => resolve({ data_url: 'data:audio/mpeg;base64,AQID', mime_type: 'audio/mpeg' }))
    expect(created).toHaveLength(0)
    expect($voicePlayback.get().status).toBe('idle')
  })

  it('stops and drops pending audio after owner/room unmount', async () => {
    let resolve: (value: { data_url: string; mime_type: string }) => void = () => undefined

    const f = read({
      speak: vi.fn(
        () =>
          new Promise<{ data_url: string; mime_type: string }>(done => {
            resolve = done
          })
      )
    })

    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    f.unmount()
    await act(async () => resolve({ data_url: 'data:audio/mpeg;base64,AQID', mime_type: 'audio/mpeg' }))
    expect(created).toHaveLength(0)
    expect(f.fail).not.toHaveBeenCalled()
  })

  it('shows a localized failure without trying a legacy or alternate provider route', async () => {
    const f = read({
      speak: vi.fn(async () => {
        throw new Error('matrix_voice_failed')
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }))
    expect(await screen.findByText('Read aloud failed')).toBeTruthy()
    expect(created).toHaveLength(0)
    expect(f.fail).toHaveBeenCalledOnce()
    expect($voicePlayback.get().status).toBe('idle')
  })
})
