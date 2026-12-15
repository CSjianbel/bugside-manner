"use client";

import { MotionConfig, motion } from "motion/react";
import { Avatar } from "@/components/ui/avatar";
import { spring } from "@/lib/motion";

/**
 * The product in one picture: a work ticket, the assignee's avatar travelling
 * onto it, and a marigold marker settling once it lands. Plays once; with
 * reduced motion the avatar is simply already there. Purely illustrative.
 */
export function HandoffScene() {
  return (
    <MotionConfig reducedMotion="user">
      <div aria-hidden="true" className="ticket max-w-md text-ink">
        <div className="ticket-body px-6 pt-5 pb-6">
          <p className="font-display text-ticket">Book the venue for the spring meetup</p>
          <p className="mt-1.5 text-meta text-graphite">Due Friday</p>
        </div>
        <div className="ticket-stub flex items-center justify-between gap-3 px-6 py-4">
          <span className="text-meta text-graphite">From Priya Sample</span>
          <span className="flex items-center gap-2.5">
            {/* Fades in as it leaves the sender's side, then travels onto the ticket. */}
            <motion.span
              className="relative inline-flex"
              initial={{ opacity: 0, x: -150, y: -14, rotate: -14, scale: 1.25 }}
              animate={{ opacity: 1, x: 0, y: 0, rotate: 0, scale: 1 }}
              transition={{
                ...spring.travel,
                opacity: { duration: 0.25, delay: 0.5 },
                delay: 0.5,
              }}
            >
              <Avatar name="Noor Example" size="lg" className="ring-4 ring-paper" />
              <motion.span
                className="absolute -top-1 -right-1 size-3.5 rounded-full bg-marigold ring-2 ring-paper"
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ ...spring.settle, delay: 1.35 }}
              />
            </motion.span>
            <span className="text-meta font-semibold">Noor</span>
          </span>
        </div>
      </div>
    </MotionConfig>
  );
}
