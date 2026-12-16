import Link from "next/link";

/** For a team that doesn't exist and one I'm not in: the API doesn't say which. */
export function TeamNotFound() {
  return (
    <>
      <h1 className="font-display text-page">Team not found</h1>
      <p className="mt-3 max-w-prose text-graphite">
        It may not exist, or you&apos;re not a member of it. Ask its owner to add you.
      </p>
      <Link href="/teams" className="link mt-6 inline-block rounded-field">
        Back to your teams
      </Link>
    </>
  );
}
