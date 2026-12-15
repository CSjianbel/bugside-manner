"use client";

import {
  ApiTeamMemberListResponse,
  type ApiTeamMemberResponse,
} from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, type ReactNode } from "react";
import { useMe } from "@/components/shell/me-context";
import { Alert } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ApiError, apiFetch } from "@/lib/api/client";
import { describeError } from "@/lib/api/describe-error";
import { useResource } from "@/lib/hooks/use-resource";
import { duration, spring } from "@/lib/motion";
import { AddMemberForm } from "./add-member-form";

/** A 404, or a 400 for a malformed id: there is no such team to show or retry. */
function isNoSuchTeam(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 404 || (error.status === 400 && error.code === "VALIDATION_FAILED");
}

interface MembersPanelProps {
  teamId: string;
  /** Names the team in the heading, when the page knows it. */
  teamName?: string;
  /** Replaces the plain "Back to teams" link. */
  nav?: ReactNode;
}

export function MembersPanel({ teamId, teamName, nav }: MembersPanelProps) {
  const me = useMe();
  const load = useCallback(
    () =>
      apiFetch(`/api/teams/${encodeURIComponent(teamId)}/members`, {
        schema: ApiTeamMemberListResponse,
      }),
    [teamId],
  );
  const members = useResource(load);

  const notFound = members.status === "error" && isNoSuchTeam(members.error);

  return (
    <>
      {!notFound &&
        (nav ?? (
          <Link href="/teams" className="link inline-block rounded-field text-ui font-normal">
            Back to teams
          </Link>
        ))}

      {notFound ? (
        <div className="max-w-xl">
          <h1 className="font-display text-page">We can&apos;t open this team</h1>
          <p className="mt-3 text-body text-graphite">
            Team not found, or you&apos;re not a member of it.{" "}
            <Link href="/teams" className="link rounded-field">
              Pick one of your teams
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <h1 className="mt-6 font-display text-page break-words">
            {teamName ? `Members of ${teamName}` : "Members"}
          </h1>

          {members.status === "loading" && (
            <p role="status" className="mt-8 flex items-center gap-2.5 text-graphite">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              Loading members
            </p>
          )}

          {members.status === "error" && (
            <Alert
              className="mt-8 max-w-xl"
              action={
                <Button variant="quiet" onClick={members.reload}>
                  Try again
                </Button>
              }
            >
              We couldn&apos;t load the members. {describeError(members.error)}
            </Alert>
          )}

          {members.status === "ready" && (
            <MemberList
              teamId={teamId}
              items={members.data.items}
              canAdd={members.data.items.some(
                (entry) => entry.userId === me.id && entry.role === "OWNER",
              )}
              onAdded={(member) =>
                members.update((data) => ({ ...data, items: [...data.items, member] }))
              }
            />
          )}
        </>
      )}
    </>
  );
}

function MemberList({
  teamId,
  items,
  canAdd,
  onAdded,
}: {
  teamId: string;
  items: ApiTeamMemberResponse[];
  canAdd: boolean;
  onAdded: (member: ApiTeamMemberResponse) => void;
}) {
  return (
    <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-16">
      <ul className="border-t border-line">
        <AnimatePresence initial={false}>
          {items.map((member) => (
            <motion.li
              key={member.userId}
              layout="position"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ layout: spring.layout, duration: duration.base }}
              className="flex items-center gap-3 border-b border-line px-1 py-3.5 sm:px-3"
            >
              <Avatar name={member.name} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="font-display text-ui font-semibold break-words">{member.name}</p>
                <p className="text-meta text-graphite break-all">{member.email}</p>
              </div>
              <span
                className={clsx(
                  "shrink-0 text-ui",
                  member.role === "OWNER" ? "font-semibold text-ink" : "font-normal text-graphite",
                )}
              >
                {member.role === "OWNER" ? "Owner" : "Member"}
              </span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      {canAdd && (
        <section
          aria-labelledby="add-member-heading"
          className="h-fit max-w-md rounded-menu border border-line bg-paper p-5 sm:p-6"
        >
          <h2 id="add-member-heading" className="font-display text-ticket">
            Add someone to this team
          </h2>
          <p className="mt-1.5 mb-5 text-ui font-normal text-graphite">
            They see the team in their list as soon as you add them.
          </p>
          <AddMemberForm teamId={teamId} onAdded={onAdded} />
        </section>
      )}
    </div>
  );
}
