import type { ApiTeamMemberResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { UserRound } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";

interface AssigneeProps {
  assigneeId: string | null;
  members: ApiTeamMemberResponse[];
  meId: string;
  /** Marigold: this one is waiting on you. */
  needsMe?: boolean;
}

/**
 * Who has the task. The one place a person sits on a ticket or in the sheet, so
 * the handoff animation (a shared `layoutId` on the avatar) has one home.
 */
export function Assignee({ assigneeId, members, meId, needsMe }: AssigneeProps) {
  const member = members.find((item) => item.userId === assigneeId);
  // Someone assigned but no longer listed. Never show their id.
  const name = assigneeId ? (member?.name ?? "Former member") : "Unassigned";

  return (
    <span className="flex min-w-0 items-center gap-2 text-meta">
      <span className="relative inline-flex">
        {member ? (
          <Avatar name={member.name} size="sm" />
        ) : (
          <span
            aria-hidden="true"
            className="inline-flex size-7 items-center justify-center rounded-full border border-dashed border-control text-graphite"
          >
            <UserRound className="size-3.5" />
          </span>
        )}
        {needsMe && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-paper bg-marigold"
          />
        )}
      </span>
      <span className={clsx("truncate", member ? "font-medium" : "text-graphite")}>
        {name}
        {assigneeId === meId && <span className="text-graphite"> (you)</span>}
      </span>
    </span>
  );
}
