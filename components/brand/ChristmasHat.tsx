'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { isChristmasSeason } from '@/lib/holiday'

/**
 * A Santa hat on the "r" of the Rehabify wordmark, in season only (lib/holiday.ts). Put it beside
 * the logo image inside a `relative` box that is exactly the logo's size: the hat is placed in
 * percentages of it, so it fits any size. Its tail hangs on the outside, away from the word.
 */
export function ChristmasHat() {
  // After mounting, so a page rendered earlier and kept in a cache never disagrees with the browser
  const [show, setShow] = useState(false)
  useEffect(() => setShow(isChristmasSeason()), [])
  if (!show) return null
  return (
    <Image
      src="/logos/christmas/santa-hat-left.svg"
      alt=""
      aria-hidden
      width={114}
      height={80}
      className="pointer-events-none absolute left-[-0.9%] top-[-4.7%] h-auto w-[13.8%] max-w-none origin-[57.5%_81.9%] -rotate-[8deg]"
    />
  )
}
