import { Button, showToast } from "@ganger/ui";
import type { ReactNode, Ref } from "react";
import { browserClipboard, copyText } from "./clipboard";

export interface CopyButtonProps {
  value: string;
  copied: string;
  failed: string;
  children: ReactNode;
  "aria-label"?: string;
  disabled?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function CopyButton({ value, copied, failed, children, ...props }: CopyButtonProps) {
  return (
    <Button
      variant="secondary"
      {...props}
      onClick={() => {
        void copyText(value, browserClipboard()).then((done) => showToast(done ? copied : failed));
      }}
    >
      {children}
    </Button>
  );
}
