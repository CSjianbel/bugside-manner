"use client";

import { Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { Deletion } from "./use-delete-task";

interface DeleteTaskProps {
  deletion: Deletion;
  onDelete: () => void;
  /** They thought better of it. */
  onDecline: () => void;
}

/** The sheet's last row: a button that asks before it deletes. */
export function DeleteTask({ deletion, onDelete, onDecline }: DeleteTaskProps) {
  const id = useId();
  const [asked, setAsked] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const declined = useRef(false);
  const { pending = false, failure } = deletion;
  // Also when the sheet is opened again while the request is still on its way.
  const asking = asked || pending || !!failure;

  useEffect(() => {
    // The safe answer gets the focus, so a second Enter deletes nothing.
    if (asking) keep.current?.focus();
    else if (declined.current) trigger.current?.focus();
    declined.current = false;
  }, [asking]);

  function decline() {
    declined.current = true;
    setAsked(false);
    onDecline();
  }

  return (
    <div className="border-t border-line pt-5">
      {asking ? (
        <div
          role="group"
          aria-labelledby={`${id}-question`}
          aria-describedby={`${id}-consequence`}
          onKeyDown={(event) => {
            // Once it's on its way there is nothing to decline: Escape closes the sheet.
            if (event.key !== "Escape" || pending) return;
            // Tells the sheet that this Escape has been used.
            event.preventDefault();
            decline();
          }}
          className="flex flex-col gap-3"
        >
          <div>
            <h3 id={`${id}-question`} className="font-display text-ui font-semibold">
              Delete this task?
            </h3>
            <p id={`${id}-consequence`} className="mt-1 text-meta text-graphite">
              It disappears for everyone in the team, and there is no undo.
            </p>
          </div>
          {failure && <Alert>{failure}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button pending={pending} onClick={onDelete}>
              Delete for everyone
            </Button>
            <Button ref={keep} variant="quiet" disabled={pending} onClick={decline}>
              Keep it
            </Button>
          </div>
        </div>
      ) : (
        <Button ref={trigger} variant="quiet" onClick={() => setAsked(true)}>
          <Trash2 aria-hidden="true" className="size-4" />
          Delete task
        </Button>
      )}
    </div>
  );
}
