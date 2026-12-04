"use client";

import { useSyncExternalStore } from "react";
import Modal from "./Modal";

interface Question {
  title: string;
  message?: string;
  /** what the button that goes ahead says */
  action: string;
  danger?: boolean;
}

type Pending = Question & { answer: (yes: boolean) => void };

let pending: Pending | undefined;
const listeners = new Set<() => void>();

function show(next?: Pending) {
  pending = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Asks in the app's own dialog; resolves false if dismissed. */
export function ask(question: Question) {
  pending?.answer(false);
  return new Promise<boolean>((resolve) => {
    show({
      ...question,
      answer: (yes) => {
        show();
        resolve(yes);
      },
    });
  });
}

/** Where `ask` appears. Mounted once. */
export function ConfirmHost() {
  const question = useSyncExternalStore(
    subscribe,
    () => pending,
    () => undefined,
  );
  if (!question) return null;
  const { title, message, action, danger, answer } = question;
  return (
    <Modal title={title} onClose={() => answer(false)}>
      {message && (
        <p className="whitespace-pre-line text-sm text-muted">{message}</p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-ghost" onClick={() => answer(false)}>
          Cancel
        </button>
        <button
          autoFocus
          className={danger ? "btn-danger" : "btn"}
          onClick={() => answer(true)}
        >
          {action}
        </button>
      </div>
    </Modal>
  );
}
