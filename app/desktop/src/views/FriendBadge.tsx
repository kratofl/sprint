/** A friend's initial in a small round badge, before their name or their shared lap. */
export function FriendBadge({ name }: { name: string }) {
  return (
    <span className="friend-badge" aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  )
}

/** "Ada" for "Ada Brandt": a friend where a full name would not fit. */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name

/** "Mon, Sep 28": the day a lap was driven or shared. */
export const shortDay = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
