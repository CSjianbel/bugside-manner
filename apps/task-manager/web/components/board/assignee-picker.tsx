"use client";

import type { ApiTeamMemberResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { Check, ChevronDown, UserRoundX } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "@/components/ui/avatar";
import { spring } from "@/lib/motion";
import { Assignee, type Arrival } from "./assignee";

interface AssigneePickerProps {
  taskId: string;
  assigneeId: string | null;
  members: ApiTeamMemberResponse[];
  meId: string;
  needsMe: boolean;
  arrival?: Arrival;
  /** null unassigns. */
  onChoose: (person: ApiTeamMemberResponse | null) => void;
}

/** The id the avatar keeps while it travels from a picker row onto the task. */
export const travelId = (taskId: string, userId: string) => `handoff:${taskId}:${userId}`;

/**
 * A button showing who has the task, and a searchable list of teammates under
 * it. The list takes its own room in the sheet, so nothing can clip it.
 */
export function AssigneePicker({
  taskId,
  assigneeId,
  members,
  meId,
  needsMe,
  arrival,
  onChoose,
}: AssigneePickerProps) {
  const id = useId();
  const still = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const addLink = useRef<HTMLAnchorElement>(null);
  /** Set when there is nobody else to hand the task to. */
  const alone = members.length === 1 && members[0]?.userId === meId ? members[0] : undefined;

  const needle = query.trim().toLowerCase();
  const found: (ApiTeamMemberResponse | null)[] = members.filter((member) =>
    [member.name, member.email].some((text) => text.toLowerCase().includes(needle)),
  );
  // null is "Unassign", offered when there is someone to remove.
  if (assigneeId && "unassign".startsWith(needle)) found.push(null);
  const active = Math.min(index, found.length - 1);
  const optionId = (at: number) => `${id}-option-${at}`;

  function show() {
    setQuery("");
    setIndex(
      Math.max(
        members.findIndex((member) => member.userId === assigneeId),
        0,
      ),
    );
    setOpen(true);
  }

  function close() {
    trigger.current?.focus();
    setOpen(false);
  }

  function choose(person: ApiTeamMemberResponse | null) {
    close();
    onChoose(person);
  }

  useEffect(() => {
    if (!open) return;
    // On touch, focusing the field would raise the keyboard over the list.
    const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    (touch ? panel : field).current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: "nearest" });
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [open]);

  function move(to: number) {
    setIndex(to);
    document.getElementById(optionId(to))?.scrollIntoView?.({ block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      // This Escape is only ours. In Next, React listens on `document`, as the
      // sheet does, so stopping propagation can't keep it from the sheet: the
      // sheet skips an Escape whose default is prevented.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      // Between the search field and the link under the list, Tab is left alone.
      const onLink = event.target === addLink.current;
      if (addLink.current && (event.shiftKey ? onLink : !onLink)) return;
      // Tab onwards from the trigger, as what's focused is about to go. Going
      // back, the trigger is the stop itself.
      if (event.shiftKey && event.target !== trigger.current) event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (found.length) move((active + step + found.length) % found.length);
    } else if (event.key === "Enter" && event.target !== addLink.current) {
      event.preventDefault();
      const person = found[active];
      if (person !== undefined) choose(person);
    }
  }

  return (
    <div ref={root} onKeyDown={onKeyDown}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            event.stopPropagation();
            show();
          }
        }}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-control border border-control bg-paper px-2.5 text-left transition-colors duration-150 hover:bg-fog"
      >
        <span className="sr-only">Assignee: </span>
        <Assignee
          assigneeId={assigneeId}
          members={members}
          meId={meId}
          needsMe={needsMe}
          size="md"
          arrival={arrival}
        />
        <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
      </button>

      {open && (
        <div
          ref={panel}
          tabIndex={-1}
          // Pressing anywhere in the panel keeps focus in the search field.
          onMouseDown={(event) => {
            if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
          }}
          className="menu-panel mt-2 rounded-menu border border-line bg-paper p-1.5 shadow-float"
        >
          <input
            ref={field}
            type="text"
            role="combobox"
            aria-label="Search members"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            placeholder="Search by name or email"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            className="h-11 w-full rounded-field border border-control bg-paper px-3 text-body text-ink placeholder:text-graphite"
          />
          <motion.ul
            layoutScroll
            id={`${id}-list`}
            role="listbox"
            aria-label="Team members"
            className="mt-1.5 max-h-64 overflow-y-auto"
          >
            {found.map((person, at) => {
              const current = !!person && person.userId === assigneeId;
              return (
                <li
                  key={person?.userId ?? "nobody"}
                  id={optionId(at)}
                  role="option"
                  aria-selected={at === active}
                  aria-current={current || undefined}
                  onPointerMove={() => setIndex(at)}
                  onClick={() => choose(person)}
                  className={clsx(
                    "flex min-h-12 cursor-pointer items-center gap-2.5 rounded-field px-2 py-1.5",
                    at === active && "bg-fog-deep outline-2 -outline-offset-2 outline-ink",
                  )}
                >
                  {person ? (
                    <motion.span
                      // Not the current one: their avatar is already on the task.
                      layoutId={still || current ? undefined : travelId(taskId, person.userId)}
                      // Glide only when handed over, not when searching moves the row.
                      layoutDependency={person.userId}
                      transition={{ layout: spring.handoff }}
                      className="inline-flex rounded-full"
                    >
                      <Avatar name={person.name} size="sm" />
                    </motion.span>
                  ) : (
                    <UserRoundX aria-hidden="true" className="mx-1.5 size-4 text-graphite" />
                  )}
                  {person ? (
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-ui">
                        {person.name}
                        {person.userId === meId && <span className="text-graphite"> (you)</span>}
                      </span>{" "}
                      <span className="block truncate text-meta text-graphite">{person.email}</span>
                    </span>
                  ) : (
                    <span className="text-ui">Unassign</span>
                  )}
                  {current && <Check aria-hidden="true" className="size-4 shrink-0" />}
                </li>
              );
            })}
          </motion.ul>
          <p role="status" className={clsx("text-meta text-graphite", !found.length && "p-2")}>
            {found.length ? "" : "No one matches that. Try another name or email."}
          </p>
          {alone && (
            <p className="border-t border-line px-2 pt-2.5 pb-1.5 text-meta text-graphite">
              Only you are in this team.{" "}
              {alone.role === "OWNER" ? (
                <Link
                  ref={addLink}
                  href={`/teams/${encodeURIComponent(alone.teamId)}/members`}
                  className="link rounded-field"
                >
                  Add a member
                </Link>
              ) : (
                "Ask the owner to add someone."
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
