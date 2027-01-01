import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { officeText, xmlText, zipEntries } from '../../lib/learn/officeText.ts'

/** A small zip, as Word and PowerPoint make them. */
function zip(files) {
  const parts = []
  const list = []
  let at = 0
  for (const [name, text, stored] of files) {
    const raw = Buffer.from(text)
    const data = stored ? raw : deflateRawSync(raw)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(stored ? 0 : 8, 8)
    head.writeUInt32LE(data.length, 18)
    head.writeUInt32LE(raw.length, 22)
    head.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(stored ? 0 : 8, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(raw.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    list.push(entry, Buffer.from(name))
    parts.push(head, Buffer.from(name), data)
    at += 30 + name.length + data.length
  }
  const middle = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(middle.length, 12)
  end.writeUInt32LE(at, 16)
  return new Uint8Array(Buffer.concat([...parts, middle, end]))
}

test('reads a Word file, joining split words and keeping paragraphs', async () => {
  const xml = '<w:p><w:r><w:t>Otta</w:t></w:r><w:r><w:t xml:space="preserve">wa rule </w:t></w:r></w:p><w:p><w:t>Pain &amp; swelling</w:t></w:p><w:p/>'
  assert.equal(await officeText(zip([['[Content_Types].xml', '<x/>'], ['word/document.xml', xml]])), 'Ottawa rule\nPain & swelling')
})

test('reads slides in number order, not name order', async () => {
  const slide = (t) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`
  const bytes = zip([['ppt/slides/slide10.xml', slide('ten')], ['ppt/slides/slide2.xml', slide('two'), true], ['ppt/slides/slide1.xml', slide('one')]])
  assert.equal(await officeText(bytes), 'one\n\ntwo\n\nten')
})

test('something that is not a zip has no text', async () => {
  assert.deepEqual(zipEntries(new Uint8Array(50)), [])
  assert.equal(await officeText(new TextEncoder().encode('hello, this is not a zip file at all')), '')
  assert.equal(xmlText('<w:tbl></w:tbl>'), '')
})
