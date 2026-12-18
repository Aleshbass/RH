import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Joy's face on the Rehabify Care screens: Judy, the HeyGen presenter who plays Joy in the clips
 * (docs/rehabify-care/08-clips.md), cropped from the intro clip. Decorative, because "Joy · AI
 * guide" or the disclosure line is always next to it. The WhatsApp mock-ups keep JoyAvatar.
 */
export function JoyFace({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <Image
      src="/care/joy-face.jpg"
      alt=""
      width={size}
      height={size}
      className={cn("shrink-0 rounded-full bg-[#eef1f4] object-cover", className)}
    />
  );
}
