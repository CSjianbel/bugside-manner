"use client";

import type { ApiMeResponse } from "@task-manager/shared/contracts";
import { ChevronDown, LogOut } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Menu } from "@/components/ui/menu";

interface UserMenuProps {
  user: ApiMeResponse;
  loggingOut: boolean;
  onLogOut: () => Promise<void>;
}

export function UserMenu({ user, loggingOut, onLogOut }: UserMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <Menu
      label={`${user.name}, account menu`}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <>
          <Avatar name={user.name} />
          <span className="hidden max-w-40 truncate font-display text-ui font-semibold sm:block">
            {user.name}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 text-graphite" />
        </>
      }
      header={
        <div className="mb-1.5 border-b border-line px-2.5 pt-1.5 pb-3">
          <p className="truncate font-display text-ui font-semibold">{user.name}</p>
          <p className="truncate text-meta text-graphite">{user.email}</p>
        </div>
      }
      items={[
        {
          label: loggingOut ? "Logging out" : "Log out",
          icon: <LogOut aria-hidden="true" className="size-4" />,
          disabled: loggingOut,
          // Stays open while pending; closes so a failure message is in view.
          onSelect: () => void onLogOut().finally(() => setOpen(false)),
        },
      ]}
    />
  );
}
