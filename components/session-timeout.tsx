"use client"

import { useEffect, useRef, useCallback } from "react"
import { useSession, signOut } from "next-auth/react"

const INACTIVITY_TIMEOUT = 12 * 60 * 1000 // 12 minutes in milliseconds
const REFRESH_INTERVAL = 1 * 60 * 1000 // Refresh session every 1 minute if active

export function SessionTimeout() {
    const { data: session, update } = useSession()
    const lastActivityRef = useRef<number>(Date.now())
    const timerRef = useRef<NodeJS.Timeout | null>(null)
    const refreshTimerRef = useRef<NodeJS.Timeout | null>(null)

    const handleActivity = useCallback(() => {
        lastActivityRef.current = Date.now()
    }, [])

    const handleLogout = useCallback(async () => {
        if (session) {
            await signOut({ redirectTo: "/login" })
        }
    }, [session])

    useEffect(() => {
        if (!session) return

        // Arm fresh: the ref was initialised at page-load, which may be long
        // before sign-in (login page left open). Without this reset the first
        // inactivity check after login sees a stale timestamp and instantly
        // signs the user back out.
        lastActivityRef.current = Date.now()

        const checkInactivity = () => {
            const now = Date.now()
            if (now - lastActivityRef.current >= INACTIVITY_TIMEOUT) {
                handleLogout()
            }
        }

        const refreshSession = async () => {
            const now = Date.now()
            // If active within the last refresh interval, update the session
            if (now - lastActivityRef.current < REFRESH_INTERVAL) {
                await update()
            }
        }

        // Set up events to track activity. `keydown` (not the deprecated
        // `keypress`) so every key — including arrows/Tab/shortcuts — counts as
        // typing, and `click` so any interaction resets the timer.
        const events = ["mousemove", "mousedown", "click", "keydown", "scroll", "touchstart"]
        events.forEach(event => {
            window.addEventListener(event, handleActivity)
        })

        // Count network requests as activity too. A user watching a long-running
        // generation is "actively using" the app even without mouse/keyboard
        // events, so an in-flight request must keep the session alive. We exclude
        // next-auth's own session endpoint — otherwise the update() call below (and
        // its focus-refetch) would register as activity and the inactivity timer
        // could never elapse.
        const originalFetch = window.fetch
        window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
            try {
                const input = args[0]
                const url =
                    typeof input === "string"
                        ? input
                        : input instanceof URL
                            ? input.href
                            : input instanceof Request
                                ? input.url
                                : ""
                if (!url.includes("/api/auth/")) {
                    handleActivity()
                }
            } catch {
                /* never let activity tracking break a request */
            }
            return originalFetch.apply(this, args)
        }

        // Check for inactivity every minute
        timerRef.current = setInterval(checkInactivity, 60 * 1000)

        // Periodically refresh session token if active
        refreshTimerRef.current = setInterval(refreshSession, REFRESH_INTERVAL)

        return () => {
            events.forEach(event => {
                window.removeEventListener(event, handleActivity)
            })
            window.fetch = originalFetch
            if (timerRef.current) clearInterval(timerRef.current)
            if (refreshTimerRef.current) clearInterval(refreshTimerRef.current)
        }
    }, [session, handleActivity, handleLogout, update])

    return null
}
