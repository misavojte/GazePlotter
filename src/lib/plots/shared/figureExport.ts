/** Figure export: file types and the clipboard. */
export type ExportFileType = '.png' | '.jpg' | '.svg'

export function getMimeType(fileType: ExportFileType): 'image/png' | 'image/jpeg' | 'image/svg+xml' {
  return fileType === '.png' ? 'image/png' : fileType === '.jpg' ? 'image/jpeg' : 'image/svg+xml'
}

export function getQuality(fileType: ExportFileType): number | undefined {
  return fileType === '.jpg' ? 0.95 : undefined
}

/** Whether this browser can put an image on the clipboard. */
export function canCopyImages(): boolean {
  return (
    typeof ClipboardItem !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.clipboard?.write === 'function'
  )
}

/**
 * Puts a figure on the clipboard as a PNG. The write starts at once with the
 * image still pending, so the browser counts the click as its gesture.
 */
export function copyBlobToClipboard(png: Promise<Blob | null>): Promise<void> {
  const image = png.then(blob => {
    if (!blob) throw new Error('The figure has nothing to draw')
    return blob
  })
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': image })])
}
