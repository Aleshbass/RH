/**
 * The words in a Word or PowerPoint file, read in the browser: both are zips of XML. No library, and
 * the file never leaves the phone. Pure functions, no imports (tests/learn-study/office.test.mjs).
 */

type Entry = { name: string; method: number; size: number; at: number }

/** The files listed at the end of a zip. */
export function zipEntries(bytes: Uint8Array): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) return []
  const out: Entry[] = []
  let at = view.getUint32(end + 16, true)
  const count = view.getUint16(end + 10, true)
  for (let n = 0; n < count && at + 46 <= bytes.length && view.getUint32(at, true) === 0x02014b50; n++) {
    const nameLength = view.getUint16(at + 28, true)
    out.push({
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      at: view.getUint32(at + 42, true),
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return out
}

async function readEntry(bytes: Uint8Array, entry: Entry, maxBytes: number): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true)
  const raw = bytes.slice(start, start + entry.size)
  if (entry.method === 0) return new TextDecoder().decode(raw)
  if (entry.method !== 8) return ''
  const reader = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const decoder = new TextDecoder()
  let out = ''
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    // A small zip can unpack to something huge: stop there
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error('too big')
    }
    out += decoder.decode(value, { stream: true })
  }
  return out + decoder.decode()
}

const unescape = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

/** Paragraphs from Word (w:) or PowerPoint (a:) XML. */
export function xmlText(xml: string): string {
  return xml
    .split(/<\/(?:w|a):p>/)
    .map((p) =>
      unescape(
        p
          .replace(/<(?:w|a):(?:tab|br)\b[^>]*\/>/g, ' ')
          .match(/<(?:w|a):t(?:\s[^>]*)?>[^<]*/g)
          ?.map((t) => t.replace(/^<[^>]*>/, ''))
          .join('') ?? ''
      ).trim()
    )
    .filter(Boolean)
    .join('\n')
}

/** The text of a .docx or .pptx (slides in order), or '' when there's none to read. */
export async function officeText(bytes: Uint8Array): Promise<string> {
  const entries = zipEntries(bytes)
  const slide = (e: Entry) => Number(e.name.match(/^ppt\/slides\/slide(\d+)\.xml$/)?.[1] ?? 0)
  const wanted = entries.some((e) => e.name === 'word/document.xml')
    ? entries.filter((e) => e.name === 'word/document.xml')
    : entries.filter((e) => slide(e) > 0).sort((a, b) => slide(a) - slide(b))
  const parts: string[] = []
  for (const e of wanted.slice(0, 200)) parts.push(xmlText(await readEntry(bytes, e, 20 * 1024 * 1024)))
  return parts.filter(Boolean).join('\n\n')
}
