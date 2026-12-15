import type { ApiTeamMemberResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { UserRound } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Avatar } from "@/components/ui/avatar";
import { duration, spring } from "@/lib/motion";

/** Seconds until the avatar has landed and the marker can follow. */
const LANDED = 0.24;

export interface Arrival {
  /** New for each handoff, so it plays once. */
  key: number;
  /** In the sheet: the avatar flies here from the element with this id. */
  travelId?: string;
  /** On the ticket: the avatar drops into place once the sheet is out of the way. */
  drop?: boolean;
  onDone?: () => void;
}

interface AssigneeProps {
  assigneeId: string | null;
  members: ApiTeamMemberResponse[];
  meId: string;
  /** Marigold: this one is waiting on you. */
  needsMe?: boolean;
  size?: "sm" | "md";
  arrival?: Arrival;
}

/**
 * Who has the task. The one place a person sits on a ticket or in the sheet, so
 * the handoff has one home. On arrival a marigold marker lands on the avatar: it
 * stays if the task is now waiting on you, and otherwise fades once seen.
 */
export function Assignee({
  assigneeId,
  members,
  meId,
  needsMe,
  size = "sm",
  arrival,
}: AssigneeProps) {
  const still = useReducedMotion();
  const member = members.find((item) => item.userId === assigneeId);
  // Someone assigned but no longer listed. Never show their id.
  const name = assigneeId ? (member?.name ?? "Former member") : "Unassigned";
  const delay = arrival?.drop ? duration.quick : 0;
  /** The avatar is flying over from the picker. */
  const flying = !still && !!arrival?.travelId;

  return (
    <span className="flex min-w-0 items-center gap-2 text-meta">
      <span className="relative inline-flex">
        {member ? (
          <motion.span
            key={`face-${arrival?.key ?? "rest"}`}
            layoutId={still ? undefined : arrival?.travelId}
            initial={arrival?.drop && !still ? { scale: 1.6, y: -10, opacity: 0 } : false}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            transition={{ ...spring.handoff, delay, layout: spring.handoff }}
            className="relative z-10 inline-flex rounded-full"
          >
            {/* Lifted in flight. Inside, so it doesn't fight the layout animation. */}
            <motion.span
              className="inline-flex rounded-full"
              animate={{ scale: flying ? [1, 1.15, 1] : 1 }}
              transition={{ duration: LANDED }}
            >
              <Avatar name={member.name} size={size} />
            </motion.span>
          </motion.span>
        ) : (
          <span
            aria-hidden="true"
            className={clsx(
              "inline-flex items-center justify-center rounded-full border border-dashed border-control text-graphite",
              size === "md" ? "size-8" : "size-7",
            )}
          >
            <UserRound className="size-3.5" />
          </span>
        )}
        {member && (needsMe || arrival) && (
          <motion.span
            key={`mark-${arrival?.key ?? "rest"}`}
            aria-hidden="true"
            initial={arrival ? { opacity: 0, scale: still ? 1 : 0 } : false}
            animate={
              needsMe
                ? { opacity: 1, scale: 1 }
                : { opacity: [0, 1, 1, 0], scale: still ? 1 : [0, 1, 1, 1] }
            }
            transition={
              needsMe
                ? { ...spring.settle, delay: delay + LANDED }
                : { duration: 1.4, times: [0, 0.12, 0.8, 1], delay: delay + LANDED }
            }
            onAnimationComplete={arrival?.onDone}
            className="absolute -top-0.5 -right-0.5 z-20 size-3 rounded-full border-2 border-paper bg-marigold"
          />
        )}
      </span>
      <motion.span
        key={arrival?.key ?? "rest"}
        // The new name fades in as the avatar lands.
        initial={arrival ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={{ duration: duration.quick, delay: still ? 0 : delay + LANDED }}
        className={clsx("truncate", member ? "font-medium" : "text-graphite")}
      >
        {name}
        {assigneeId === meId && (
          // Not read out when "assigned to you" already says it.
          <span aria-hidden={needsMe || undefined} className="text-graphite">
            {" "}
            (you)
          </span>
        )}
        {needsMe && <span className="sr-only">, assigned to you</span>}
      </motion.span>
    </span>
  );
}
