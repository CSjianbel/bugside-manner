"use client";

import type { ApiTeamResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/api/describe-error";
import { loadTeams } from "@/lib/api/teams";
import { useResource } from "@/lib/hooks/use-resource";
import { duration, spring } from "@/lib/motion";
import { CreateTeamForm } from "./create-team-form";

export function TeamsScreen() {
  const teams = useResource(loadTeams);

  return (
    <>
      <h1 className="font-display text-page">Teams</h1>

      {teams.status === "loading" && (
        <p role="status" className="mt-8 flex items-center gap-2.5 text-graphite">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          Loading your teams
        </p>
      )}

      {teams.status === "error" && (
        <Alert
          className="mt-8 max-w-xl"
          action={
            <Button variant="quiet" onClick={teams.reload}>
              Try again
            </Button>
          }
        >
          We couldn&apos;t load your teams. {describeError(teams.error)}
        </Alert>
      )}

      {teams.status === "ready" && (
        <TeamsContent
          items={teams.data.items}
          onCreated={(team) => teams.update((data) => ({ ...data, items: [team, ...data.items] }))}
        />
      )}
    </>
  );
}

function TeamsContent({
  items,
  onCreated,
}: {
  items: ApiTeamResponse[];
  onCreated: (team: ApiTeamResponse) => void;
}) {
  const isEmpty = items.length === 0;

  return (
    <div
      className={clsx(
        "mt-8 grid gap-10",
        isEmpty ? "max-w-md" : "lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-16",
      )}
    >
      {!isEmpty && (
        <ul className="border-t border-line">
          <AnimatePresence initial={false}>
            {items.map((team) => (
              <motion.li
                key={team.id}
                layout="position"
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ layout: spring.layout, duration: duration.base }}
                className="relative flex items-center justify-between gap-4 border-b border-line px-1 py-4 transition-colors hover:bg-fog-deep has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ink sm:px-3"
              >
                <Link
                  href={`/teams/${team.id}`}
                  // The whole row is the target; the link name stays just the team name.
                  className="min-w-0 rounded-field font-display text-ticket break-words after:absolute after:inset-0 focus-visible:outline-none"
                >
                  {team.name}
                </Link>
                <span
                  className={clsx(
                    "shrink-0 text-ui",
                    team.myRole === "OWNER"
                      ? "font-semibold text-ink"
                      : "font-normal text-graphite",
                  )}
                >
                  {team.myRole === "OWNER" ? "Owner" : "Member"}
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      {/*
       * After the list, so a phone shows my teams first. Always the same place in
       * the tree, so focus survives the first team arriving.
       */}
      <section
        aria-labelledby="new-team-heading"
        className="h-fit max-w-md rounded-menu border border-line bg-paper p-5 sm:p-6"
      >
        <h2 id="new-team-heading" className="font-display text-ticket">
          {isEmpty ? "Create your first team" : "New team"}
        </h2>
        <p className="mt-1.5 mb-5 text-ui font-normal text-graphite">
          {isEmpty
            ? "A team shares one board of tasks. Name it, then add the people you work with."
            : "Name it, then add the people you work with."}
        </p>
        <CreateTeamForm onCreated={onCreated} />
      </section>
    </div>
  );
}
