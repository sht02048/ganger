import type { MenuItemConstructorOptions } from "electron";

export function fileMenu(options: {
  label: string;
  closeWindowLabel: string;
}): MenuItemConstructorOptions {
  return {
    id: "file",
    label: options.label,
    submenu: [
      {
        id: "file-close-window",
        role: "close",
        label: options.closeWindowLabel,
        accelerator: "CommandOrControl+W",
      },
    ],
  };
}
