import type { MatrixPetOverlaySnapshot } from '../../../shared/matrix-pet-overlay'

interface PetOverlayCopy {
  yourTurn: string
  failed: string
  done: string
  popIn: string
}

/** Status bubble and pop-in labels for the popped-out Work pet overlay window. */
export const petOverlayCopy: Record<MatrixPetOverlaySnapshot['locale'], PetOverlayCopy> = {
  vi: {
    yourTurn: 'Đến lượt bạn',
    failed: 'Có lỗi xảy ra',
    done: 'Đã xong',
    popIn: 'Về Atum'
  },
  en: {
    yourTurn: 'Your turn',
    failed: 'Something went wrong',
    done: 'Done',
    popIn: 'Back to Atum'
  },
  ja: {
    yourTurn: 'あなたの番です',
    failed: '問題が発生しました',
    done: '完了',
    popIn: 'Atumに戻す'
  },
  zh: {
    yourTurn: '轮到你了',
    failed: '出现了问题',
    done: '已完成',
    popIn: '返回 Atum'
  },
  'zh-hant': {
    yourTurn: '輪到你了',
    failed: '發生問題',
    done: '已完成',
    popIn: '返回 Atum'
  }
}
