import type React from "react";
import { atom, type EditorStore } from "../../editor-jotai";

export type OverwriteConfirmState =
  | {
      active: true;
      title: string;
      description: React.ReactNode;
      actionLabel: string;
      color: "danger" | "warning";

      onClose: () => void;
      onConfirm: () => void;
      onReject: () => void;
    }
  | { active: false };

export const overwriteConfirmStateAtom = atom<OverwriteConfirmState>({
  active: false,
});

export async function openConfirmModal(
  store: EditorStore,
  {
    title,
    description,
    actionLabel,
    color,
  }: {
    title: string;
    description: React.ReactNode;
    actionLabel: string;
    color: "danger" | "warning";
  },
) {
  return new Promise<boolean>((resolve) => {
    store.set(overwriteConfirmStateAtom, {
      active: true,
      onConfirm: () => resolve(true),
      onClose: () => resolve(false),
      onReject: () => resolve(false),
      title,
      description,
      actionLabel,
      color,
    });
  });
}
