import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { stopVoicePlayback } from '@/lib/voice-playback-engine'
import { $voicePlayback } from '@/store/voice-playback'

import type { MatrixUiBridge } from '../../shared/matrix'
import type { MatrixVoiceBridge } from '../../shared/matrix-voice'

import { MatrixReadAloud } from './voice'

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

  return { bridge, command, fail }
}

beforeEach(() => {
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
