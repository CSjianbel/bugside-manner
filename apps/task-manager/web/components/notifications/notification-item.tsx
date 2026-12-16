"use client";

import type { ApiNotificationResponse } from "@task-manager/shared/contracts";
import { clsx } from "clsx";
import { motion } from "motion/react";
import { Avatar } from "@/components/ui/avatar";
import { DATE_LOCALE } from "@/lib/date-locale";
import { spring } from "@/lib/motion";

const WHEN = new Intl.DateTimeFormat(DATE_LOCALE, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

interface NotificationItemProps {
  item: ApiNotificationResponse;
  unread: boolean;
  onOpen: (item: ApiNotificationResponse) => void;
}

export function NotificationItem({ item, unread, onOpen }: NotificationItemProps) {
  const { assignedByName, taskTitle } = item.payload;

  return (
    <motion.li layout="position" transition={spring.layout}>
      <button
        type="button"
        onClick={() => onOpen(item)}
        className="flex w-full items-start gap-3 rounded-field px-2.5 py-3 text-left transition-colors duration-150 hover:bg-fog"
      >
        <Avatar name={assignedByName} />
        <span className="min-w-0 flex-1">
          <span
            className={clsx("block text-ui break-words", unread ? "text-ink" : "text-graphite")}
          >
            <span className="font-semibold">{assignedByName}</span> assigned you{" "}
            <span className="font-semibold">{taskTitle}</span>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 text-meta text-graphite">
            <time dateTime={item.createdAt}>{WHEN.format(new Date(item.createdAt))}</time>
            {unread && (
              <span className="flex items-center gap-1.5 font-semibold text-ink">
                <span aria-hidden="true" className="size-2 rounded-full bg-marigold" />
                Unread
              </span>
            )}
          </span>
        </span>
      </button>
    </motion.li>
  );
}
