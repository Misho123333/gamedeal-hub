import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { User } from "@supabase/supabase-js"
import { supabase } from "./lib/supabase"

const CHEAPSHARK_DEALS_URL =
    "https://www.cheapshark.com/api/1.0/deals?storeID=1,7,8,13,25&sortBy=DealRating"
const GAMERPOWER_GIVEAWAYS_URL =
    "https://www.gamerpower.com/api/giveaways?platform=pc"

const storeFilters = [
    {
        name: "All",
        url: CHEAPSHARK_DEALS_URL,
        source: "all",
        storeID: null,
    },
    {
        name: "Steam",
        url: "https://www.cheapshark.com/api/1.0/deals?storeID=1",
        source: "cheapshark",
        storeID: "1",
    },
    {
        name: "Epic Games Store",
        url: "https://www.cheapshark.com/api/1.0/deals?storeID=25",
        source: "cheapshark",
        storeID: "25",
    },
    {
        name: "GOG",
        url: "https://www.cheapshark.com/api/1.0/deals?storeID=7",
        source: "cheapshark",
        storeID: "7",
    },
    {
        name: "Ubisoft",
        url: "https://www.cheapshark.com/api/1.0/deals?storeID=13",
        source: "cheapshark",
        storeID: "13",
    },
    {
        name: "EA",
        url: "https://www.cheapshark.com/api/1.0/deals?storeID=8",
        source: "cheapshark",
        storeID: "8",
    },
    {
        name: "Google Play",
        url: "https://www.gamerpower.com/api/giveaways?platform=android",
        source: "gamerpower",
        storeID: null,
    },
] as const

type CheapSharkDeal = {
    dealID: string
    gameID: string
    title: string
    salePrice: string
    normalPrice: string
    savings: string
    thumb: string
    storeID: string
    steamRatingPercent: string
    dealRating: string
}

type GamerPowerGiveaway = {
    id: number
    title: string
    worth: string
    image: string
    thumbnail: string
    end_date: string
    platforms: string
    open_giveaway_url: string
    gamerpower_url: string
}

type Deal = {
    id: string
    title: string
    store: string
    old: string
    price: string
    discount: string
    image: string
    rating: number
    dealUrl: string
}

type Currency = "EUR" | "USD"
type PriceFormatter = (usdAmount: string | number) => string
type AffiliateConfig = {
    epicCreatorCode: string
    steamRef: string
    gogAffiliateId: string
}

type NotificationItem = {
    id: string
    title: string
    message: string
    timestamp: string
    image?: string
}

const AFFILIATE_IDS = {
    EPIC_CREATOR_CODE: "GAMEDEALHUB",
    STEAM_REF: "gamedealhub",
    GOG_AFFILIATE_ID: "gamedealhub",
    DEFAULT_UTM: "?utm_source=gamedealhub&utm_medium=app&utm_campaign=deals",
} as const

const DEFAULT_AFFILIATE_CONFIG: AffiliateConfig = {
    epicCreatorCode: AFFILIATE_IDS.EPIC_CREATOR_CODE,
    steamRef: AFFILIATE_IDS.STEAM_REF,
    gogAffiliateId: AFFILIATE_IDS.GOG_AFFILIATE_ID,
}

function buildAffiliateUrl(
    outboundUrl: string,
    store: string,
    config: AffiliateConfig,
) {
    try {
        const url = new URL(outboundUrl)
        const defaultParams = new URLSearchParams(
            AFFILIATE_IDS.DEFAULT_UTM.replace(/^\?/, ""),
        )
        defaultParams.forEach((value, key) => url.searchParams.set(key, value))

        const normalizedStore = store.toLowerCase()
        if (normalizedStore.includes("epic")) {
            url.searchParams.set("creatorCode", config.epicCreatorCode)
        } else if (normalizedStore.includes("steam")) {
            url.searchParams.set("ref", config.steamRef)
        } else if (normalizedStore.includes("gog")) {
            url.searchParams.set("affiliate_id", config.gogAffiliateId)
        }
        return url.toString()
    } catch {
        const separator = outboundUrl.includes("?") ? "&" : "?"
        return `${outboundUrl}${separator}${AFFILIATE_IDS.DEFAULT_UTM.replace(/^\?/, "")}`
    }
}

const money = (value: string) =>
    Number(value) === 0 ? "FREE" : `$${Number(value).toFixed(2)}`

const parseUsdPrice = (priceStr: string) => {
    if (!priceStr || priceStr === "FREE") return 0
    const parsed = Number(priceStr.replace(/[^0-9.]/g, ""))
    return Number.isFinite(parsed) ? parsed : 0
}

const parseDiscountPercent = (discountStr: string) =>
    Math.abs(Number(discountStr.replace(/[^0-9.-]/g, ""))) || 0

const majorStoreNames = new Map([
    ["1", "Steam"],
    ["7", "GOG"],
    ["8", "EA"],
    ["13", "Ubisoft"],
    ["25", "Epic Games Store"],
])

const currencySymbol = (currency: Currency) => (currency === "EUR" ? "€" : "$")

const createPriceFormatter =
    (currency: Currency, usdToEurRate: number): PriceFormatter => (usdAmount) => {
        if (usdAmount === "FREE") return "FREE"
        const usdValue =
            typeof usdAmount === "number"
                ? usdAmount
                : Number(usdAmount.replace(/[^0-9.]/g, ""))
        if (!Number.isFinite(usdValue)) return String(usdAmount)
        if (usdValue === 0) return "FREE"
        const convertedValue =
            currency === "EUR" ? usdValue * usdToEurRate : usdValue
        return `${currencySymbol(currency)}${convertedValue.toFixed(2)}`
    }

const toDeal = (deal: CheapSharkDeal, stores: Map<string, string>): Deal => ({
    id: deal.dealID,
    title: deal.title,
    store: stores.get(deal.storeID) ?? `Store ${deal.storeID}`,
    old: money(deal.normalPrice),
    price: money(deal.salePrice),
    discount: `-${Math.round(Number(deal.savings))}%`,
    image: deal.thumb,
    rating:
        Number(deal.steamRatingPercent) || Math.round(Number(deal.dealRating) * 10),
    dealUrl: `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(deal.dealID)}`,
})

const giveawayStoreName = (giveaway: GamerPowerGiveaway) => {
    const source = `${giveaway.title} ${giveaway.platforms}`.toLowerCase()
    if (source.includes("epic")) return "Epic Games Store"
    if (source.includes("steam")) return "Steam"
    if (source.includes("gog")) return "GOG"
    if (source.includes("ubisoft")) return "Ubisoft"
    if (source.includes("ea app") || source.includes("origin")) return "EA"
    return "PC Giveaway"
}

const toGiveawayDeal = (giveaway: GamerPowerGiveaway): Deal => ({
    id: `gamerpower-${giveaway.id}`,
    title: giveaway.title,
    store: giveawayStoreName(giveaway),
    old: giveaway.worth && giveaway.worth !== "N/A" ? giveaway.worth : "$0.00",
    price: "FREE",
    discount: "-100%",
    image: giveaway.thumbnail || giveaway.image,
    rating: 100,
    dealUrl: giveaway.open_giveaway_url || giveaway.gamerpower_url,
})

type Screen = "home" | "detail" | "wishlist" | "profile"
type IconName =
    | "home"
    | "heart"
    | "user"
    | "search"
    | "bell"
    | "arrow"
    | "share"
    | "game"
    | "clock"
    | "tag"
    | "spark"
    | "filter"
    | "close"
    | "mail"

function Icon({
    name,
    size = 20,
    filled = false,
}: {
    name: IconName
    size?: number
    filled?: boolean
}) {
    const paths: Record<IconName, ReactNode> = {
        home: (
            <path d="M3 10.8 12 3l9 7.8v9.7a.5.5 0 0 1-.5.5h-5.2v-6.2H8.7V21H3.5a.5.5 0 0 1-.5-.5v-9.7Z" />
        ),
        heart: (
            <path d="M20.8 4.8a5.6 5.6 0 0 0-7.9 0L12 5.7l-.9-.9a5.6 5.6 0 0 0-7.9 7.9l.9.9L12 21.4l7.9-7.8.9-.9a5.6 5.6 0 0 0 0-7.9Z" />
        ),
        user: (
            <>
                <circle cx="12" cy="8" r="4" />
                <path d="M4.8 21a7.2 7.2 0 0 1 14.4 0" />
            </>
        ),
        search: (
            <>
                <circle cx="10.7" cy="10.7" r="6.7" />
                <path d="m16 16 4.5 4.5" />
            </>
        ),
        bell: (
            <>
                <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
                <path d="M14 21h-4" />
            </>
        ),
        arrow: <path d="m15 18-6-6 6-6" />,
        share: (
            <>
                <circle cx="18" cy="5" r="2.5" />
                <circle cx="6" cy="12" r="2.5" />
                <circle cx="18" cy="19" r="2.5" />
                <path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5" />
            </>
        ),
        game: (
            <>
                <path d="M7.4 7h9.2a5.4 5.4 0 0 1 5.1 7.2l-1.3 3.6a2.7 2.7 0 0 1-4.3 1.1l-1.8-1.5H9.7l-1.8 1.5a2.7 2.7 0 0 1-4.3-1.1l-1.3-3.6A5.4 5.4 0 0 1 7.4 7Z" />
                <path d="M7 10v5M4.5 12.5h5M17 11.5h.01M19.5 14h.01" />
            </>
        ),
        clock: (
            <>
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3.5 2" />
            </>
        ),
        tag: (
            <path d="M20.5 13.5 13.6 20.4a2 2 0 0 1-2.8 0L3.6 13.2a2 2 0 0 1-.6-1.4V4a1 1 0 0 1 1-1h7.8a2 2 0 0 1 1.4.6l7.3 7.1a2 2 0 0 1 0 2.8ZM8 8h.01" />
        ),
        spark: (
            <path d="m12 2 1.4 5.3L18 4l-2.1 5.1L22 9l-5.3 3 4.2 3.3-5.8-1.1.8 5.8-3.9-4.5L8.1 20l.8-5.8-5.8 1.1L7.3 12 2 9l6.1.1L6 4l4.6 3.3L12 2Z" />
        ),
        filter: (
            <>
                <path d="M4 6h16M7 12h10M10 18h4" />
                <circle cx="8" cy="6" r="1.5" />
                <circle cx="15" cy="12" r="1.5" />
                <circle cx="12" cy="18" r="1.5" />
            </>
        ),
        close: <path d="m6 6 12 12M18 6 6 18" />,
        mail: (
            <>
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m4 7 8 6 8-6" />
            </>
        ),
    }

    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {paths[name]}
        </svg>
    )
}

function Logo({ compact = false }: { compact?: boolean }) {
    return (
        <div className="logo">
            <span className="logo-mark">
                <Icon name="game" size={compact ? 18 : 20} />
            </span>
            {!compact && (
                <span className="logo-name">
                    GAMEDEAL <b>HUB</b>
                </span>
            )}
        </div>
    )
}

function BottomNav({
    current,
    onNavigate,
}: {
    current: Screen
    onNavigate: (screen: Screen) => void
}) {
    const items: { id: Screen; icon: IconName; label: string }[] = [
        { id: "home", icon: "home", label: "Discover" },
        { id: "wishlist", icon: "heart", label: "Wishlist" },
        { id: "profile", icon: "user", label: "Profile" },
    ]

    return (
        <nav className="bottom-nav" aria-label="Primary navigation">
            {items.map((item) => (
                <button
                    className={current === item.id ? "nav-item active" : "nav-item"}
                    key={item.id}
                    onClick={() => onNavigate(item.id)}
                    type="button"
                >
                    <Icon name={item.icon} size={20} filled={current === item.id} />
                    <span>{item.label}</span>
                </button>
            ))}
        </nav>
    )
}

function BottomSheet({
    title,
    eyebrow,
    onClose,
    children,
}: {
    title: string
    eyebrow: string
    onClose: () => void
    children: ReactNode
}) {
    useEffect(() => {
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose()
        }
        window.addEventListener("keydown", closeOnEscape)
        return () => window.removeEventListener("keydown", closeOnEscape)
    }, [onClose])

    return (
        <div className="sheet-overlay" onClick={onClose}>
            <section
                className="bottom-sheet"
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onClick={(event) => event.stopPropagation()}
            >
                <div className="sheet-handle" />
                <header className="sheet-header">
                    <div>
                        <span className="eyebrow">{eyebrow}</span>
                        <h2>{title}</h2>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close">
                        <Icon name="close" size={18} />
                    </button>
                </header>
                {children}
            </section>
        </div>
    )
}

function NotificationsDrawer({
    notifications,
    unreadIds,
    onMarkAllRead,
    onClose,
}: {
    notifications: NotificationItem[]
    unreadIds: string[]
    onMarkAllRead: () => void
    onClose: () => void
}) {
    useEffect(() => {
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose()
        }
        window.addEventListener("keydown", closeOnEscape)
        return () => window.removeEventListener("keydown", closeOnEscape)
    }, [onClose])

    return (
        <div className="sheet-overlay notification-overlay" onClick={onClose}>
            <aside
                className="notifications-drawer"
                role="dialog"
                aria-modal="true"
                aria-label="Notifications"
                onClick={(event) => event.stopPropagation()}
            >
                <header className="drawer-header">
                    <div>
                        <span className="eyebrow">PRICE WATCH</span>
                        <h2>Notifications</h2>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close">
                        <Icon name="close" size={18} />
                    </button>
                </header>
                <div className="drawer-toolbar">
                    <span>
                        {unreadIds.length
                            ? `${unreadIds.length} new alerts`
                            : "You're all caught up"}
                    </span>
                    <button
                        type="button"
                        onClick={onMarkAllRead}
                        disabled={unreadIds.length === 0}
                    >
                        Mark all as read
                    </button>
                </div>
                <div className="notification-list">
                    {notifications.map((notification) => {
                        const unread = unreadIds.includes(notification.id)
                        return (
                            <article
                                className={
                                    unread ? "notification-card unread" : "notification-card"
                                }
                                key={notification.id}
                            >
                                <div className="notification-art">
                                    {notification.image ? (
                                        <img src={notification.image} alt="" />
                                    ) : (
                                        <Icon name="game" size={19} />
                                    )}
                                </div>
                                <div>
                                    <strong>{notification.title}</strong>
                                    <p>{notification.message}</p>
                                    <time>{notification.timestamp}</time>
                                </div>
                                {unread && <span className="unread-dot" aria-label="Unread" />}
                            </article>
                        )
                    })}
                    {notifications.length === 0 && (
                        <div className="drawer-empty">
                            <Icon name="bell" size={24} />
                            <span>New price alerts will appear here.</span>
                        </div>
                    )}
                </div>
            </aside>
        </div>
    )
}

function Toggle({
    checked,
    onChange,
    label,
}: {
    checked: boolean
    onChange: (checked: boolean) => void
    label: string
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            className={checked ? "toggle-switch active" : "toggle-switch"}
            onClick={() => onChange(!checked)}
        >
            <span />
        </button>
    )
}

function DealCard({
    deal,
    formatPrice,
    saved,
    onSave,
    onOpen,
}: {
    deal: Deal
    formatPrice: PriceFormatter
    saved: boolean
    onSave: () => void
    onOpen: () => void
}) {
    return (
        <article className="deal-card" onClick={onOpen}>
            <img src={deal.image} alt="" className="deal-cover" />
            <div className="deal-info">
                <div className="deal-kicker">LIVE DEAL</div>
                <div className="deal-title">{deal.title}</div>
                <span className={`store-badge ${deal.store.toLowerCase()}`}>
                    {deal.store}
                </span>
                <div className="price-row">
                    <span className="old-price">{formatPrice(deal.old)}</span>
                    <strong className={deal.price === "FREE" ? "free-price" : ""}>
                        {formatPrice(deal.price)}
                    </strong>
                    <span className="discount">{deal.discount}</span>
                </div>
            </div>
            <button
                type="button"
                className={saved ? "save-button saved" : "save-button"}
                aria-label={saved ? "Remove from wishlist" : "Save to wishlist"}
                onClick={(event) => {
                    event.stopPropagation()
                    onSave()
                }}
            >
                <Icon name="heart" size={19} filled={saved} />
            </button>
        </article>
    )
}

function DealListSkeleton() {
    return (
        <div className="deal-skeleton-list" aria-label="Loading live deals">
            {[0, 1, 2].map((item) => (
                <div className="deal-skeleton" key={item}>
                    <span className="skeleton-cover" />
                    <div>
                        <span className="skeleton-line short" />
                        <span className="skeleton-line title" />
                        <span className="skeleton-pill" />
                        <span className="skeleton-line price" />
                    </div>
                </div>
            ))}
        </div>
    )
}

function HomeScreen({
    deals,
    formatPrice,
    loading,
    error,
    savedIds,
    notifications,
    unreadIds,
    onMarkAllRead,
    onDealsLoaded,
    onToggleSaved,
    onOpenDeal,
    onNavigate,
}: {
    deals: Deal[]
    formatPrice: PriceFormatter
    loading: boolean
    error: string | null
    savedIds: string[]
    notifications: NotificationItem[]
    unreadIds: string[]
    onMarkAllRead: () => void
    onDealsLoaded: (deals: Deal[]) => void
    onToggleSaved: (id: string) => void
    onOpenDeal: (deal: Deal) => void
    onNavigate: (screen: Screen) => void
}) {
    const categories = storeFilters.map((filter) => filter.name)
    const [category, setCategory] = useState("All")
    const [categoryDeals, setCategoryDeals] = useState<Record<string, Deal[]>>({})
    const [categoryPages, setCategoryPages] = useState<Record<string, number>>({
        All: 0,
    })
    const [hasMoreByCategory, setHasMoreByCategory] = useState<
        Record<string, boolean>
    >({ All: true })
    const [loadingCategories, setLoadingCategories] = useState<string[]>([])
    const [loadingMore, setLoadingMore] = useState(false)
    const [categoryErrors, setCategoryErrors] =
        useState<Record<string, string | null>>({})
    const [query, setQuery] = useState("")
    const [searchResults, setSearchResults] = useState<Deal[]>([])
    const [searching, setSearching] = useState(false)
    const [filterOpen, setFilterOpen] = useState(false)
    const [notificationsOpen, setNotificationsOpen] = useState(false)
    const [genres, setGenres] = useState<string[]>([])
    const [draftGenres, setDraftGenres] = useState<string[]>([])
    const [freeOnly, setFreeOnly] = useState(false)
    const [draftFreeOnly, setDraftFreeOnly] = useState(false)
    const [minDiscount, setMinDiscount] = useState(0)
    const [draftMinDiscount, setDraftMinDiscount] = useState(0)
    const [heroIndex, setHeroIndex] = useState(0)
    const contentRef = useRef<HTMLDivElement>(null)
    const [showBackToTop, setShowBackToTop] = useState(false)

    const genreOptions = ["Action", "RPG", "Indie", "Strategy", "Sports"]
    const activeFilterCount =
        genres.length + Number(freeOnly) + Number(minDiscount > 0)
    const hasFetchedCategory = Object.prototype.hasOwnProperty.call(
        categoryDeals,
        category,
    )
    const sourceDeals =
        categoryDeals[category] ?? (category === "All" ? deals : [])
    const categoryLoading =
        loadingCategories.includes(category) ||
        (category === "All" && !hasFetchedCategory && loading)
    const categoryError =
        categoryErrors[category] ??
        (category === "All" && !hasFetchedCategory ? error : null)

    const topDiscountDeals = useMemo(() => {
        const pool = sourceDeals.length > 0 ? sourceDeals : deals
        const discounted = pool.filter(
            (deal) => deal.price !== "FREE" && parseDiscountPercent(deal.discount) > 0,
        )
        const fallbackPool = discounted.length > 0 ? discounted : pool
        return [...fallbackPool]
            .sort(
                (a, b) =>
                    parseDiscountPercent(b.discount) - parseDiscountPercent(a.discount),
            )
            .slice(0, 5)
    }, [sourceDeals, deals])

    useEffect(() => {
        setHeroIndex(0)
    }, [category, topDiscountDeals.length])

    useEffect(() => {
        if (topDiscountDeals.length <= 1) return
        const timer = window.setInterval(() => {
            setHeroIndex((prev) => (prev + 1) % topDiscountDeals.length)
        }, 4500)
        return () => window.clearInterval(timer)
    }, [topDiscountDeals.length])

    useEffect(() => {
        const trimmed = query.trim()
        if (!trimmed) {
            setSearchResults([])
            setSearching(false)
            return
        }

        const controller = new AbortController()
        const timer = window.setTimeout(async () => {
            setSearching(true)
            try {
                const filter = storeFilters.find((item) => item.name === category)
                if (filter?.source === "gamerpower") {
                    setSearchResults([])
                    return
                }
                const storeParam = filter?.storeID
                    ? `storeID=${filter.storeID}`
                    : "storeID=1,7,8,13,25"
                const url = `https://www.cheapshark.com/api/1.0/deals?${storeParam}&title=${encodeURIComponent(trimmed)}&pageSize=30`

                const response = await fetch(url, { signal: controller.signal })
                if (!response.ok) return

                const rawDeals = (await response.json()) as CheapSharkDeal[]
                if (!Array.isArray(rawDeals)) return

                const storeNames = filter?.storeID
                    ? new Map([[filter.storeID, filter.name]])
                    : majorStoreNames
                const mapped = rawDeals.map((deal) => toDeal(deal, storeNames))

                setSearchResults(mapped)
                onDealsLoaded(mapped)
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return
            } finally {
                setSearching(false)
            }
        }, 400)

        return () => {
            window.clearTimeout(timer)
            controller.abort()
        }
    }, [query, category])

    const activeHeroDeal = topDiscountDeals[heroIndex] ?? null

    const isSearching = query.trim().length > 0
    const activePool = isSearching ? searchResults : sourceDeals

    const visibleDeals = activePool.filter(
        (deal) =>
            (!freeOnly || deal.price === "FREE") &&
            parseDiscountPercent(deal.discount) >= minDiscount,
    )
    const draftMatchCount = activePool.filter(
        (deal) =>
            (!draftFreeOnly || deal.price === "FREE") &&
            parseDiscountPercent(deal.discount) >= draftMinDiscount,
    ).length

    const fetchCategoryDeals = async (nextCategory: string, page = 0) => {
        const filter = storeFilters.find((item) => item.name === nextCategory)
        if (!filter || loadingCategories.includes(nextCategory) || loadingMore) {
            return
        }

        if (page === 0) {
            setLoadingCategories((current) => [...current, nextCategory])
        } else {
            setLoadingMore(true)
        }
        setCategoryErrors((current) => ({ ...current, [nextCategory]: null }))

        try {
            const requestUrl =
                filter.source === "gamerpower"
                    ? filter.url
                    : `${filter.url}&pageSize=20&pageNumber=${page}`

            const [response, pcGiveawaysResponse] = await Promise.all([
                fetch(requestUrl),
                filter.source === "all" && page === 0
                    ? fetch(GAMERPOWER_GIVEAWAYS_URL).catch(() => null)
                    : Promise.resolve(null),
            ])
            if (!response.ok) {
                throw new Error(`${nextCategory} deals are temporarily unavailable.`)
            }

            let liveDeals: Deal[]
            if (filter.source === "gamerpower") {
                const giveaways = (await response.json()) as GamerPowerGiveaway[]
                if (!Array.isArray(giveaways)) {
                    throw new Error("Google Play returned an unexpected response.")
                }
                liveDeals = giveaways.map((giveaway) => ({
                    ...toGiveawayDeal(giveaway),
                    store: "Google Play",
                }))
                setHasMoreByCategory((prev) => ({ ...prev, [nextCategory]: false }))
            } else {
                const rawDeals = (await response.json()) as CheapSharkDeal[]
                if (!Array.isArray(rawDeals)) {
                    throw new Error(`${nextCategory} returned an unexpected response.`)
                }
                setHasMoreByCategory((prev) => ({
                    ...prev,
                    [nextCategory]: rawDeals.length === 20,
                }))

                const storeNames = filter.storeID
                    ? new Map([[filter.storeID, filter.name]])
                    : majorStoreNames
                const cheapSharkDeals = rawDeals.map((deal) => toDeal(deal, storeNames))
                let freeDeals: Deal[] = []
                if (filter.source === "all" && page === 0 && pcGiveawaysResponse?.ok) {
                    const giveaways =
                        (await pcGiveawaysResponse.json()) as GamerPowerGiveaway[]
                    if (Array.isArray(giveaways)) {
                        freeDeals = giveaways.slice(0, 5).map(toGiveawayDeal)
                    }
                }
                liveDeals = [...freeDeals, ...cheapSharkDeals]
            }

            setCategoryPages((prev) => ({ ...prev, [nextCategory]: page }))
            setCategoryDeals((current) => {
                const existing =
                    page === 0
                        ? []
                        : current[nextCategory] ?? (nextCategory === "All" ? deals : [])
                const merged = new Map(existing.map((d) => [d.id, d] as const))
                liveDeals.forEach((d) => merged.set(d.id, d))
                return {
                    ...current,
                    [nextCategory]: Array.from(merged.values()),
                }
            })
            onDealsLoaded(liveDeals)
        } catch (requestError) {
            setCategoryErrors((current) => ({
                ...current,
                [nextCategory]:
                    requestError instanceof Error
                        ? requestError.message
                        : `${nextCategory} deals could not be loaded.`,
            }))
        } finally {
            setLoadingCategories((current) =>
                current.filter((item) => item !== nextCategory),
            )
            setLoadingMore(false)
        }
    }

    const selectCategory = (nextCategory: string) => {
        setCategory(nextCategory)
        if (!Object.prototype.hasOwnProperty.call(categoryDeals, nextCategory)) {
            void fetchCategoryDeals(nextCategory, 0)
        }
    }

    const openFilters = () => {
        setDraftGenres(genres)
        setDraftFreeOnly(freeOnly)
        setDraftMinDiscount(minDiscount)
        setFilterOpen(true)
    }

    const toggleDraftGenre = (genre: string) =>
        setDraftGenres((current) =>
            current.includes(genre)
                ? current.filter((item) => item !== genre)
                : [...current, genre],
        )

    const applyFilters = () => {
        setGenres(draftGenres)
        setFreeOnly(draftFreeOnly)
        setMinDiscount(draftMinDiscount)
        setFilterOpen(false)
    }

    return (
        <>
            <div
                ref={contentRef}
                className="phone-content home-screen"
                onScroll={(event) => {
                    setShowBackToTop(event.currentTarget.scrollTop > 350)
                }}
            >
                <header className="app-header">
                    <Logo />
                    <button
                        type="button"
                        className="icon-button notification"
                        aria-label="Notifications"
                        onClick={() => setNotificationsOpen(true)}
                    >
                        <Icon name="bell" size={20} />
                        {unreadIds.length > 0 && <span />}
                    </button>
                </header>

                <div className="search-row">
                    <div className="search-box">
                        <Icon name="search" size={18} />
                        <input
                            aria-label="Search games"
                            placeholder="Search games & deals"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </div>
                    <button
                        type="button"
                        className={
                            activeFilterCount ? "filter-button active" : "filter-button"
                        }
                        onClick={openFilters}
                        aria-label="Filter deals"
                    >
                        <Icon name="filter" size={18} />
                        {activeFilterCount > 0 && <span>{activeFilterCount}</span>}
                    </button>
                </div>

                <div
                    role="button"
                    tabIndex={0}
                    className="hero-card"
                    onClick={() => activeHeroDeal && onOpenDeal(activeHeroDeal)}
                    onKeyDown={(event) => {
                        if ((event.key === "Enter" || event.key === " ") && activeHeroDeal) {
                            event.preventDefault()
                            onOpenDeal(activeHeroDeal)
                        }
                    }}
                >
                    {activeHeroDeal && (
                        <img
                            src={activeHeroDeal.image}
                            alt={`${activeHeroDeal.title} deal`}
                        />
                    )}
                    <span className="hero-overlay" />
                    <span className="epic-logo">
                        {activeHeroDeal ? activeHeroDeal.discount : "TOP"}
                        <br />
                        OFF
                    </span>
                    <span className="hero-copy">
                        <span className="eyebrow">
                            {activeHeroDeal
                                ? `BIGGEST DISCOUNT · ${activeHeroDeal.store.toUpperCase()}`
                                : "TOP DISCOUNTS"}
                        </span>
                        <strong>
                            {activeHeroDeal
                                ? activeHeroDeal.title
                                : loading
                                    ? "Finding top discounts…"
                                    : "Best Deals"}
                        </strong>
                        <span className="hero-link">
                            {activeHeroDeal ? (
                                <>
                                    {formatPrice(activeHeroDeal.old)} →{" "}
                                    <b>{formatPrice(activeHeroDeal.price)}</b> · View deal <b>→</b>
                                </>
                            ) : (
                                "Loading deals…"
                            )}
                        </span>
                    </span>
                    {topDiscountDeals.length > 1 && (
                        <span
                            className="hero-pages"
                            onClick={(event) => event.stopPropagation()}
                        >
                            {topDiscountDeals.map((item, idx) => (
                                <i
                                    key={item.id}
                                    style={{
                                        cursor: "pointer",
                                        opacity: idx === heroIndex ? 1 : 0.35,
                                        width: idx === heroIndex ? "18px" : undefined,
                                    }}
                                    onClick={() => setHeroIndex(idx)}
                                />
                            ))}
                        </span>
                    )}
                </div>

                <div className="category-scroll">
                    {categories.map((item) => (
                        <button
                            type="button"
                            className={category === item ? "category active" : "category"}
                            onClick={() => selectCategory(item)}
                            key={item}
                        >
                            {item}
                        </button>
                    ))}
                </div>

                <div className="section-heading">
                    <div>
                        <span className="eyebrow">TRENDING NOW</span>
                        <strong>Best deals</strong>
                    </div>
                    <button type="button">View all</button>
                </div>

                <div className="deal-list">
                    {(categoryLoading || searching) && <DealListSkeleton />}
                    {categoryError && !categoryLoading && !searching && (
                        <div className="data-message error-message">
                            {categoryError}
                            <button
                                type="button"
                                onClick={() => void fetchCategoryDeals(category, 0)}
                            >
                                Retry
                            </button>
                        </div>
                    )}
                    {!categoryLoading &&
                        !searching &&
                        !categoryError &&
                        visibleDeals.length === 0 && (
                            <div className="data-message">No matching live deals found.</div>
                        )}
                    {!categoryLoading &&
                        !searching &&
                        visibleDeals.map((deal) => (
                            <DealCard
                                deal={deal}
                                formatPrice={formatPrice}
                                key={deal.id}
                                saved={savedIds.includes(deal.id)}
                                onSave={() => onToggleSaved(deal.id)}
                                onOpen={() => onOpenDeal(deal)}
                            />
                        ))}
                    {!isSearching &&
                        !categoryLoading &&
                        !categoryError &&
                        visibleDeals.length > 0 &&
                        (hasMoreByCategory[category] ?? true) && (
                            <button
                                type="button"
                                className="add-game-button"
                                disabled={loadingMore}
                                onClick={() =>
                                    void fetchCategoryDeals(
                                        category,
                                        (categoryPages[category] ?? 0) + 1,
                                    )
                                }
                            >
                                {loadingMore ? "Loading..." : "＋ Load more deals"}
                            </button>
                        )}
                </div>

                {showBackToTop && (
                    <button
                        type="button"
                        className="back-to-top-button"
                        aria-label="Back to top"
                        onClick={() =>
                            contentRef.current?.scrollTo({
                                top: 0,
                                behavior: "smooth",
                            })
                        }
                    >
                        ↑
                    </button>
                )}

                <BottomNav current="home" onNavigate={onNavigate} />
            </div>
            {filterOpen && (
                <BottomSheet
                    eyebrow="REFINE RESULTS"
                    title="Filter deals"
                    onClose={() => setFilterOpen(false)}
                >
                    <div className="sheet-section">
                        <div className="sheet-label">
                            <span>Genres</span>
                            <small>SELECT MULTIPLE</small>
                        </div>
                        <div className="filter-chips">
                            {genreOptions.map((genre) => (
                                <button
                                    type="button"
                                    key={genre}
                                    className={draftGenres.includes(genre) ? "active" : ""}
                                    onClick={() => toggleDraftGenre(genre)}
                                >
                                    {genre}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="sheet-option-row">
                        <div>
                            <strong>Free Games Only</strong>
                            <span>Show deals priced at $0.00</span>
                        </div>
                        <Toggle
                            checked={draftFreeOnly}
                            onChange={setDraftFreeOnly}
                            label="Free games only"
                        />
                    </div>
                    <div className="sheet-section range-section">
                        <div className="sheet-label">
                            <span>Minimum discount</span>
                            <strong>{draftMinDiscount}%+ off</strong>
                        </div>
                        <input
                            type="range"
                            min="0"
                            max="90"
                            step="10"
                            value={draftMinDiscount}
                            onChange={(event) =>
                                setDraftMinDiscount(Number(event.target.value))
                            }
                            aria-label="Minimum discount"
                            style={
                                {
                                    "--range-progress": `${draftMinDiscount / 0.9}%`,
                                } as React.CSSProperties
                            }
                        />
                        <div className="range-scale">
                            <span>Any</span>
                            <span>50%</span>
                            <span>90%</span>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="sheet-primary-button"
                        onClick={applyFilters}
                    >
                        Apply Filters
                        <span>{draftMatchCount} deals</span>
                    </button>
                </BottomSheet>
            )}
            {notificationsOpen && (
                <NotificationsDrawer
                    notifications={notifications}
                    unreadIds={unreadIds}
                    onMarkAllRead={onMarkAllRead}
                    onClose={() => setNotificationsOpen(false)}
                />
            )}
        </>
    )
}

function DetailScreen({
    deal,
    currency,
    formatPrice,
    saved,
    onOpenOutbound,
    onToggleSaved,
    onSaveAlertToCloud,
    onNavigate,
}: {
    deal: Deal | null
    currency: Currency
    formatPrice: PriceFormatter
    saved: boolean
    onOpenOutbound: (url: string, store: string) => void
    onToggleSaved: () => void
    onSaveAlertToCloud: (deal: Deal, targetPrice: number, notifyOnlyFree: boolean) => void
    onNavigate: (screen: Screen) => void
}) {
    const [claimed, setClaimed] = useState(false)
    const [alertOpen, setAlertOpen] = useState(false)
    const [freeOnlyAlert, setFreeOnlyAlert] = useState(false)
    const [targetPrice, setTargetPrice] = useState(30)
    const [savedTarget, setSavedTarget] = useState<number | null>(null)

    useEffect(() => {
        setClaimed(false)
        setAlertOpen(false)
        setFreeOnlyAlert(false)
        setTargetPrice(30)
        setSavedTarget(null)
    }, [deal?.id, currency])

    if (!deal) {
        return (
            <div className="phone-content detail-screen empty-detail">
                <button
                    type="button"
                    className="glass-button"
                    onClick={() => onNavigate("home")}
                    aria-label="Back"
                >
                    <Icon name="arrow" />
                </button>
                <strong>Select a live deal to see its details.</strong>
            </div>
        )
    }

    const claimDeal = () => {
        setClaimed(true)
        onOpenOutbound(deal.dealUrl, deal.store)
    }

    const saveAlert = () => {
        const finalTarget = freeOnlyAlert ? 0 : targetPrice
        onSaveAlertToCloud(deal, finalTarget, freeOnlyAlert)
        setSavedTarget(finalTarget)
        setAlertOpen(false)
    }

    return (
        <>
            <div className="phone-content detail-screen">
                <div className="detail-hero">
                    <img src={deal.image} alt={`${deal.title} game artwork`} />
                    <span className="detail-gradient" />
                    <div className="detail-actions">
                        <button
                            type="button"
                            className="glass-button"
                            onClick={() => onNavigate("home")}
                            aria-label="Back"
                        >
                            <Icon name="arrow" />
                        </button>
                        <div>
                            <button
                                type="button"
                                className={saved ? "glass-button liked" : "glass-button"}
                                onClick={onToggleSaved}
                                aria-label="Save game"
                            >
                                <Icon name="heart" filled={saved} />
                            </button>
                            <button type="button" className="glass-button" aria-label="Share">
                                <Icon name="share" />
                            </button>
                        </div>
                    </div>
                    <div className="cover-meta">
                        <span className="critic-score">{deal.rating || "—"}</span>
                        <span>
                            USER SCORE
                            <br />
                            <b>LIVE RATING</b>
                        </span>
                    </div>
                </div>

                <div className="detail-body">
                    <div className="detail-topline">
                        <span className="store-badge">{deal.store.toUpperCase()}</span>
                        <span className="countdown">
                            <Icon name="clock" size={13} /> Live deal
                        </span>
                    </div>
                    <div className="game-title">{deal.title.toUpperCase()}</div>
                    <div className="game-subtitle">Available now from {deal.store}.</div>
                    <div className="genre-row">
                        <span>PC GAME</span>
                        <span>LIVE OFFER</span>
                        <span>{deal.discount} OFF</span>
                    </div>

                    <div className="deal-panel">
                        <div>
                            <span className="panel-label">CURRENT DEAL</span>
                            <div>
                                <s>{formatPrice(deal.old)}</s>
                                <strong>{formatPrice(deal.price)}</strong>
                            </div>
                        </div>
                        <span className="big-discount">{deal.discount}</span>
                    </div>

                    <div className="price-note">
                        <Icon name="spark" size={16} />
                        <span>
                            <b>Live CheapShark price</b> · Regularly {formatPrice(deal.old)}
                        </span>
                    </div>

                    <button type="button" className="claim-button" onClick={claimDeal}>
                        <span className="steam-symbol">◉</span>
                        <span>
                            {claimed
                                ? `Opening ${deal.store}…`
                                : deal.price === "FREE"
                                    ? `Get Free Game on ${deal.store}`
                                    : `Claim Deal on ${deal.store}`}
                        </span>
                        <b>↗</b>
                    </button>
                    <div className="affiliate-note">
                        Affiliate link: We may earn a small commission at no extra cost to
                        you.
                    </div>
                    <button
                        type="button"
                        className={saved ? "wishlist-button active" : "wishlist-button"}
                        onClick={() => setAlertOpen(true)}
                    >
                        <Icon name="bell" size={18} filled={saved} />
                        {savedTarget !== null
                            ? savedTarget === 0
                                ? "Alert set for FREE"
                                : `Alert set under ${currencySymbol(currency)}${savedTarget}`
                            : "Add to Wishlist / Set Price Alert"}
                    </button>

                    <div className="about-game">
                        <span className="eyebrow">ABOUT THIS GAME</span>
                        <p>
                            This offer is provided live by CheapShark. Prices can change at
                            any time; follow the store link to confirm availability.
                        </p>
                    </div>
                </div>
            </div>
            {alertOpen && (
                <BottomSheet
                    eyebrow="PRICE DROP ALERT"
                    title="Set Price Alert"
                    onClose={() => setAlertOpen(false)}
                >
                    <div className="alert-game-summary">
                        <img src={deal.image} alt="" />
                        <div>
                            <strong>{deal.title}</strong>
                            <span>
                                Current price <b>{formatPrice(deal.price)}</b>
                            </span>
                        </div>
                    </div>
                    <div className="sheet-option-row">
                        <div>
                            <strong>Notify me only when FREE</strong>
                            <span>Wait for a 100% discount</span>
                        </div>
                        <Toggle
                            checked={freeOnlyAlert}
                            onChange={setFreeOnlyAlert}
                            label="Notify me only when free"
                        />
                    </div>
                    <div
                        className={
                            freeOnlyAlert
                                ? "sheet-section range-section disabled"
                                : "sheet-section range-section"
                        }
                    >
                        <div className="sheet-label">
                            <span>Custom target price</span>
                            <label className="price-field">
                                Under
                                <input
                                    type="number"
                                    min="1"
                                    max="200"
                                    value={targetPrice}
                                    disabled={freeOnlyAlert}
                                    onChange={(event) =>
                                        setTargetPrice(
                                            Math.min(200, Math.max(1, Number(event.target.value))),
                                        )
                                    }
                                    aria-label={`Target price in ${currency}`}
                                />
                                {currency}
                            </label>
                        </div>
                        <input
                            type="range"
                            min="1"
                            max="200"
                            value={targetPrice}
                            disabled={freeOnlyAlert}
                            onChange={(event) => setTargetPrice(Number(event.target.value))}
                            aria-label={`Target price in ${currency}`}
                            style={
                                {
                                    "--range-progress": `${targetPrice / 2}%`,
                                } as React.CSSProperties
                            }
                        />
                        <div className="range-scale">
                            <span>{currencySymbol(currency)}1</span>
                            <span>{currencySymbol(currency)}100</span>
                            <span>{currencySymbol(currency)}200</span>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="sheet-primary-button"
                        onClick={saveAlert}
                    >
                        <Icon name="bell" size={17} />
                        Save Alert
                    </button>
                </BottomSheet>
            )}
        </>
    )
}

function WishlistScreen({
    deals,
    formatPrice,
    savedIds,
    notifications,
    unreadIds,
    onMarkAllRead,
    onToggleSaved,
    onOpenDeal,
    onNavigate,
}: {
    deals: Deal[]
    formatPrice: PriceFormatter
    savedIds: string[]
    notifications: NotificationItem[]
    unreadIds: string[]
    onMarkAllRead: () => void
    onToggleSaved: (id: string) => void
    onOpenDeal: (deal: Deal) => void
    onNavigate: (screen: Screen) => void
}) {
    const [previewEmpty, setPreviewEmpty] = useState(false)
    const [notificationsOpen, setNotificationsOpen] = useState(false)
    const savedItems = deals.filter((deal) => savedIds.includes(deal.id))
    const items = previewEmpty ? [] : savedItems
    const freeCount = items.filter((deal) => deal.price === "FREE").length
    const totalSavings = items.reduce(
        (total, deal) =>
            total +
            Math.max(0, parseUsdPrice(deal.old) - parseUsdPrice(deal.price)),
        0,
    )

    return (
        <>
            <div className="phone-content wishlist-screen">
                <header className="wishlist-header">
                    <div>
                        <span className="eyebrow">YOUR COLLECTION</span>
                        <div className="wishlist-title">Wishlist</div>
                    </div>
                    <div className="wishlist-header-actions">
                        <button
                            type="button"
                            role="switch"
                            aria-checked={previewEmpty}
                            className={
                                previewEmpty
                                    ? "empty-preview-toggle active"
                                    : "empty-preview-toggle"
                            }
                            onClick={() => setPreviewEmpty(!previewEmpty)}
                            aria-label="Preview empty wishlist"
                        >
                            <span>Empty</span>
                            <i />
                        </button>
                        <button
                            type="button"
                            className="icon-button notification"
                            aria-label="Notifications"
                            onClick={() => setNotificationsOpen(true)}
                        >
                            <Icon name="bell" size={20} />
                            {unreadIds.length > 0 && <span />}
                        </button>
                    </div>
                </header>

                {items.length > 0 ? (
                    <>
                        <div className="watch-summary">
                            <div className="summary-icon">
                                <Icon name="tag" />
                            </div>
                            <div>
                                <strong>
                                    {freeCount || items.length}{" "}
                                    {freeCount ? "free game alerts" : "live price alerts"}
                                </strong>
                                <span>Save {formatPrice(totalSavings)} on your watchlist</span>
                            </div>
                            <button type="button">VIEW</button>
                        </div>

                        <div className="wishlist-filters">
                            <button type="button" className="active">
                                All <span>{items.length}</span>
                            </button>
                            <button type="button">Deals</button>
                            <button type="button">Alerts</button>
                        </div>

                        <div className="wishlist-list">
                            {items.map((game) => (
                                <article
                                    className="wishlist-card"
                                    key={game.id}
                                    onClick={() => onOpenDeal(game)}
                                >
                                    <img src={game.image} alt="" />
                                    <div className="wishlist-info">
                                        <div className="wishlist-card-top">
                                            <span
                                                className={`status-badge ${game.price === "FREE" ? "" : "watching"
                                                    }`}
                                            >
                                                {game.price === "FREE" ? "FREE NOW" : "DEAL MATCH"}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={(event) => {
                                                    event.stopPropagation()
                                                    onToggleSaved(game.id)
                                                }}
                                                aria-label={`Remove ${game.title}`}
                                            >
                                                <Icon name="heart" size={17} filled />
                                            </button>
                                        </div>
                                        <strong>{game.title}</strong>
                                        <span className="game-genre">Live deal · {game.store}</span>
                                        <div className="target-row">
                                            <span>
                                                Regular <b>{formatPrice(game.old)}</b>
                                            </span>
                                            <div>
                                                <small>CURRENT</small>
                                                <strong
                                                    className={game.price === "FREE" ? "free-price" : ""}
                                                >
                                                    {formatPrice(game.price)}
                                                </strong>
                                            </div>
                                        </div>
                                    </div>
                                </article>
                            ))}
                        </div>

                        <button
                            type="button"
                            className="add-game-button"
                            onClick={() => onNavigate("home")}
                        >
                            <span>＋</span> Find more games
                        </button>
                    </>
                ) : (
                    <div className="wishlist-empty-state">
                        <div className="empty-state-icon">
                            <Icon name="heart" size={29} />
                            <span>
                                <Icon name="spark" size={12} />
                            </span>
                        </div>
                        <strong>No saved games yet</strong>
                        <p>
                            Save games you love and we’ll notify you when their prices drop.
                        </p>
                        <button type="button" onClick={() => onNavigate("home")}>
                            <Icon name="search" size={16} />
                            Browse Deals
                        </button>
                    </div>
                )}
                <BottomNav current="wishlist" onNavigate={onNavigate} />
            </div>
            {notificationsOpen && (
                <NotificationsDrawer
                    notifications={notifications}
                    unreadIds={unreadIds}
                    onMarkAllRead={onMarkAllRead}
                    onClose={() => setNotificationsOpen(false)}
                />
            )}
        </>
    )
}

function ProfileScreen({
    user,
    currency,
    platforms,
    freeAlerts,
    priceDrops,
    affiliateConfig,
    outboundClicks,
    onPlatformsChange,
    onFreeAlertsChange,
    onPriceDropsChange,
    onAffiliateConfigChange,
    onCurrencyChange,
    onNavigate,
}: {
    user: User | null
    currency: Currency
    platforms: string[]
    freeAlerts: boolean
    priceDrops: boolean
    affiliateConfig: AffiliateConfig
    outboundClicks: number
    onPlatformsChange: (platforms: string[]) => void
    onFreeAlertsChange: (val: boolean) => void
    onPriceDropsChange: (val: boolean) => void
    onAffiliateConfigChange: (config: AffiliateConfig) => void
    onCurrencyChange: (currency: Currency) => void
    onNavigate: (screen: Screen) => void
}) {
    const currencies: Currency[] = ["EUR", "USD"]
    const platformOptions = [
        "Steam",
        "Epic Games Store",
        "GOG",
        "EA",
        "Ubisoft",
        "Google Play",
    ]
    const [loginProvider, setLoginProvider] =
        useState<"Google" | "Apple" | "Email" | null>(null)
    const [authMode, setAuthMode] = useState<"signin" | "signup">("signin")
    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [authLoading, setAuthLoading] = useState(false)
    const [authError, setAuthError] = useState<string | null>(null)
    const [legalView, setLegalView] =
        useState<"privacy" | "terms" | "affiliate" | null>(null)
    const [affiliateOpen, setAffiliateOpen] = useState(false)

    const togglePlatform = (platform: string) => {
        const updated = platforms.includes(platform)
            ? platforms.filter((item) => item !== platform)
            : [...platforms, platform]
        onPlatformsChange(updated)
    }

    const handleOAuthSignIn = async (provider: "google" | "apple") => {
        setAuthError(null)
        const { error } = await supabase.auth.signInWithOAuth({
            provider,
            options: { redirectTo: window.location.origin },
        })
        if (error) {
            setAuthError(error.message)
            setLoginProvider(provider === "google" ? "Google" : "Apple")
        }
    }

    const completeEmailAuth = async () => {
        if (!email || !password) return
        setAuthLoading(true)
        setAuthError(null)
        try {
            if (authMode === "signup") {
                const { error } = await supabase.auth.signUp({ email, password })
                if (error) throw error
            } else {
                const { error } = await supabase.auth.signInWithPassword({
                    email,
                    password,
                })
                if (error) throw error
            }
            setLoginProvider(null)
            setPassword("")
        } catch (err) {
            setAuthError(
                err instanceof Error ? err.message : "Authentication failed.",
            )
        } finally {
            setAuthLoading(false)
        }
    }

    const handleSignOut = async () => {
        await supabase.auth.signOut()
    }

    return (
        <>
            <div className="phone-content profile-screen">
                <header className="profile-header">
                    <div>
                        <span className="eyebrow">YOUR ACCOUNT</span>
                        <h1>Profile & Settings</h1>
                    </div>
                    <div className="profile-logo">
                        <Logo compact />
                    </div>
                </header>

                <section className="user-card">
                    <div className={user ? "avatar" : "avatar guest-avatar"}>
                        <Icon name="user" size={24} />
                    </div>
                    <div className="user-card-copy">
                        <span>{user ? "CLOUD SYNC ACTIVE" : "GUEST MODE"}</span>
                        <strong>
                            {user
                                ? user.email ?? "Connected Account"
                                : "You are browsing as a Guest"}
                        </strong>
                        <small>
                            {user
                                ? "Your Wishlist & settings are saved in Supabase"
                                : "Sign in to sync your Wishlist and receive real-time price alerts"}
                        </small>
                    </div>
                    {user && (
                        <button
                            type="button"
                            className="sign-out-button"
                            onClick={() => void handleSignOut()}
                        >
                            Sign out
                        </button>
                    )}
                </section>

                {!user && (
                    <div className="sign-in-options">
                        <button
                            type="button"
                            onClick={() => void handleOAuthSignIn("google")}
                        >
                            <span className="provider-mark google-mark">G</span>
                            Sign in with Google
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleOAuthSignIn("apple")}
                        >
                            <span className="provider-mark">A</span>
                            Sign in with Apple
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setAuthError(null)
                                setLoginProvider("Email")
                            }}
                        >
                            <span className="provider-mark">
                                <Icon name="mail" size={11} />
                            </span>
                            Continue with Email
                        </button>
                    </div>
                )}

                <section className="settings-section">
                    <div className="settings-heading">
                        <span className="eyebrow">PREFERENCES</span>
                        <strong>Make it yours</strong>
                    </div>

                    <div className="setting-block">
                        <div className="setting-title">
                            <span>Currency</span>
                            <small>DEAL PRICES</small>
                        </div>
                        <div className="currency-selector">
                            {currencies.map((item) => (
                                <button
                                    type="button"
                                    className={currency === item ? "active" : ""}
                                    key={item}
                                    onClick={() => onCurrencyChange(item)}
                                >
                                    {item} ({currencySymbol(item)})
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="setting-block">
                        <div className="setting-title">
                            <span>Preferred Platforms</span>
                            <small>{platforms.length} SELECTED</small>
                        </div>
                        <div className="platform-toggle-list">
                            {platformOptions.map((platform) => (
                                <div className="compact-setting-row" key={platform}>
                                    <span>{platform}</span>
                                    <Toggle
                                        checked={platforms.includes(platform)}
                                        onChange={() => togglePlatform(platform)}
                                        label={`Prefer ${platform}`}
                                    />
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="setting-block">
                        <div className="setting-title">
                            <span>Push Notifications</span>
                            <small>ALERT TYPES</small>
                        </div>
                        <div className="platform-toggle-list">
                            <div className="compact-setting-row">
                                <div>
                                    <span>Free games alerts</span>
                                    <small>Weekly giveaways and 100% off deals</small>
                                </div>
                                <Toggle
                                    checked={freeAlerts}
                                    onChange={onFreeAlertsChange}
                                    label="Free games alerts"
                                />
                            </div>
                            <div className="compact-setting-row">
                                <div>
                                    <span>Wishlist price drops</span>
                                    <small>When a saved game meets your target</small>
                                </div>
                                <Toggle
                                    checked={priceDrops}
                                    onChange={onPriceDropsChange}
                                    label="Wishlist price drops"
                                />
                            </div>
                        </div>
                    </div>
                </section>

                <section className="settings-section affiliate-config-section">
                    <button
                        type="button"
                        className="affiliate-config-toggle"
                        aria-expanded={affiliateOpen}
                        onClick={() => setAffiliateOpen(!affiliateOpen)}
                    >
                        <div>
                            <span className="eyebrow">CREATOR TOOLS</span>
                            <strong>Creator / Affiliate Config</strong>
                        </div>
                        <div className="affiliate-click-stat">
                            <b>{outboundClicks}</b>
                            <span>OUTBOUND CLICKS</span>
                        </div>
                        <span
                            className={
                                affiliateOpen ? "config-chevron open" : "config-chevron"
                            }
                        >
                            ↓
                        </span>
                    </button>
                    {affiliateOpen && (
                        <div className="affiliate-config-body">
                            <label>
                                Epic creator code
                                <input
                                    value={affiliateConfig.epicCreatorCode}
                                    onChange={(event) =>
                                        onAffiliateConfigChange({
                                            ...affiliateConfig,
                                            epicCreatorCode: event.target.value,
                                        })
                                    }
                                />
                            </label>
                            <label>
                                Steam referral
                                <input
                                    value={affiliateConfig.steamRef}
                                    onChange={(event) =>
                                        onAffiliateConfigChange({
                                            ...affiliateConfig,
                                            steamRef: event.target.value,
                                        })
                                    }
                                />
                            </label>
                            <label>
                                GOG affiliate ID
                                <input
                                    value={affiliateConfig.gogAffiliateId}
                                    onChange={(event) =>
                                        onAffiliateConfigChange({
                                            ...affiliateConfig,
                                            gogAffiliateId: event.target.value,
                                        })
                                    }
                                />
                            </label>
                            <button
                                type="button"
                                onClick={() =>
                                    onAffiliateConfigChange(DEFAULT_AFFILIATE_CONFIG)
                                }
                            >
                                Reset defaults
                            </button>
                        </div>
                    )}
                </section>

                <section className="settings-section legal-section">
                    <div className="settings-heading">
                        <span className="eyebrow">LEGAL & SUPPORT</span>
                        <strong>Information</strong>
                    </div>
                    <div className="legal-links">
                        <button type="button" onClick={() => setLegalView("privacy")}>
                            <span>Privacy Policy</span>
                            <b>→</b>
                        </button>
                        <button type="button" onClick={() => setLegalView("terms")}>
                            <span>Terms of Service</span>
                            <b>→</b>
                        </button>
                        <button type="button" onClick={() => setLegalView("affiliate")}>
                            <span>Affiliate Disclosure</span>
                            <b>→</b>
                        </button>
                    </div>
                    <div className="aggregator-disclaimer">
                        <Icon name="tag" size={17} />
                        <p>
                            GameDeal Hub aggregates deals from third-party stores. Prices and
                            availability may change, and purchases are completed directly with
                            each retailer.
                        </p>
                    </div>
                </section>

                <BottomNav current="profile" onNavigate={onNavigate} />
            </div>
            {legalView && (
                <BottomSheet
                    eyebrow="GAMEDEAL HUB"
                    title={
                        legalView === "privacy"
                            ? "Privacy Policy"
                            : legalView === "terms"
                                ? "Terms of Service"
                                : "Affiliate Disclosure"
                    }
                    onClose={() => setLegalView(null)}
                >
                    <div className="legal-sheet-copy">
                        {legalView === "privacy" ? (
                            <>
                                <strong>Your privacy matters.</strong>
                                <p>
                                    GameDeal Hub stores only the preferences and alerts needed to
                                    provide deal tracking. We do not sell personal information.
                                    Connected account providers may process sign-in data under
                                    their own privacy terms.
                                </p>
                            </>
                        ) : legalView === "terms" ? (
                            <>
                                <strong>Use of deal information.</strong>
                                <p>
                                    Deal listings are supplied by third parties and may change
                                    without notice. Always confirm the final price, region, and
                                    product details with the retailer before purchasing.
                                </p>
                            </>
                        ) : (
                            <>
                                <strong>How GameDeal Hub stays free.</strong>
                                <p>
                                    Some outbound store links are affiliate links. If you claim or
                                    purchase a deal through one of these links, a store partner
                                    may pay GameDeal Hub a small commission at no additional cost
                                    to you. Commissions never determine deal ranking or displayed
                                    prices.
                                </p>
                            </>
                        )}
                        <button type="button" onClick={() => setLegalView(null)}>
                            Got it
                        </button>
                    </div>
                </BottomSheet>
            )}
            {loginProvider && (
                <BottomSheet
                    eyebrow="WELCOME TO GAMEDEAL HUB"
                    title={
                        loginProvider === "Email"
                            ? authMode === "signup"
                                ? "Create your account"
                                : "Sign in with Email"
                            : `Sign in with ${loginProvider}`
                    }
                    onClose={() => setLoginProvider(null)}
                >
                    <form
                        className="login-sheet"
                        onSubmit={(event) => {
                            event.preventDefault()
                            void completeEmailAuth()
                        }}
                    >
                        <div className="login-provider-icon">
                            {loginProvider === "Email" ? (
                                <Icon name="mail" size={22} />
                            ) : (
                                loginProvider.charAt(0)
                            )}
                        </div>
                        <strong>
                            {loginProvider === "Email"
                                ? authMode === "signup"
                                    ? "Register to sync your Wishlist"
                                    : "Welcome back, gamer"
                                : `Continue securely with ${loginProvider}`}
                        </strong>
                        <p>
                            Sync saved games, price targets, and notification preferences on
                            all your devices.
                        </p>
                        {authError && (
                            <div className="data-message error-message">{authError}</div>
                        )}
                        {loginProvider === "Email" && (
                            <>
                                <label className="email-field">
                                    Email address
                                    <div>
                                        <Icon name="mail" size={16} />
                                        <input
                                            type="email"
                                            required
                                            value={email}
                                            onChange={(event) => setEmail(event.target.value)}
                                            placeholder="you@example.com"
                                            autoComplete="email"
                                        />
                                    </div>
                                </label>
                                <label className="email-field">
                                    Password (min. 6 characters)
                                    <div>
                                        <Icon name="user" size={16} />
                                        <input
                                            type="password"
                                            required
                                            minLength={6}
                                            value={password}
                                            onChange={(event) => setPassword(event.target.value)}
                                            placeholder="••••••••"
                                            autoComplete={
                                                authMode === "signup"
                                                    ? "new-password"
                                                    : "current-password"
                                            }
                                        />
                                    </div>
                                </label>
                            </>
                        )}
                        <button
                            type="submit"
                            className="login-submit"
                            disabled={authLoading}
                        >
                            {authLoading
                                ? "Please wait…"
                                : authMode === "signup"
                                    ? "Create Account"
                                    : `Continue with ${loginProvider}`}
                        </button>
                        {loginProvider === "Email" && (
                            <button
                                type="button"
                                className="sign-out-button"
                                style={{ width: "100%", marginTop: "4px" }}
                                onClick={() => {
                                    setAuthError(null)
                                    setAuthMode(authMode === "signin" ? "signup" : "signin")
                                }}
                            >
                                {authMode === "signin"
                                    ? "Don't have an account? Create one"
                                    : "Already have an account? Sign in"}
                            </button>
                        )}
                        <small>
                            By continuing, you agree to the Terms of Service and acknowledge
                            the Privacy Policy.
                        </small>
                    </form>
                </BottomSheet>
            )}
        </>
    )
}

export default function App() {
    const [activeScreen, setActiveScreen] = useState<Screen>("home")
    const [user, setUser] = useState<User | null>(null)
    const [currency, setCurrency] = useState<Currency>(() => {
        const savedCurrency = localStorage.getItem("gamedeal-currency")
        return savedCurrency === "USD" || savedCurrency === "EUR"
            ? savedCurrency
            : "EUR"
    })
    const [platforms, setPlatforms] = useState<string[]>([
        "Steam",
        "Epic Games Store",
        "GOG",
        "Ubisoft",
        "EA",
        "Google Play",
    ])
    const [freeAlerts, setFreeAlerts] = useState(true)
    const [priceDrops, setPriceDrops] = useState(true)
    const [usdToEurRate, setUsdToEurRate] = useState(0.912)
    const [affiliateConfig, setAffiliateConfig] = useState<AffiliateConfig>(
        () => {
            try {
                const storedConfig = localStorage.getItem("gamedeal-affiliate-config")
                return storedConfig
                    ? { ...DEFAULT_AFFILIATE_CONFIG, ...JSON.parse(storedConfig) }
                    : DEFAULT_AFFILIATE_CONFIG
            } catch {
                return DEFAULT_AFFILIATE_CONFIG
            }
        },
    )
    const [outboundClicks, setOutboundClicks] = useState(() => {
        const storedClicks = Number(
            localStorage.getItem("gamedeal-outbound-clicks"),
        )
        return Number.isFinite(storedClicks) ? storedClicks : 0
    })
    const [deals, setDeals] = useState<Deal[]>([])
    const [giveaway, setGiveaway] = useState<GamerPowerGiveaway | null>(null)
    const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null)
    const [savedIds, setSavedIds] = useState<string[]>([])
    const [readNotificationIds, setReadNotificationIds] =
        useState<string[] | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const formatPrice = useMemo(
        () => createPriceFormatter(currency, usdToEurRate),
        [currency, usdToEurRate],
    )

    useEffect(() => {
        localStorage.setItem("gamedeal-currency", currency)
    }, [currency])

    useEffect(() => {
        localStorage.setItem(
            "gamedeal-affiliate-config",
            JSON.stringify(affiliateConfig),
        )
    }, [affiliateConfig])

    useEffect(() => {
        localStorage.setItem("gamedeal-outbound-clicks", String(outboundClicks))
    }, [outboundClicks])

    useEffect(() => {
        void supabase.auth.getSession().then(({ data: { session } }) => {
            setUser(session?.user ?? null)
        })

        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, session) => {
            setUser(session?.user ?? null)
        })

        return () => subscription.unsubscribe()
    }, [])

    useEffect(() => {
        if (!user) {
            setSavedIds([])
            return
        }

        const loadUserCloudData = async () => {
            const [{ data: wishlistRows }, { data: prefs }] = await Promise.all([
                supabase
                    .from("wishlists")
                    .select("*")
                    .eq("user_id", user.id)
                    .order("created_at", { ascending: false }),
                supabase
                    .from("user_preferences")
                    .select("*")
                    .eq("user_id", user.id)
                    .maybeSingle(),
            ])

            if (wishlistRows) {
                setSavedIds(wishlistRows.map((row) => row.game_id))
                const cloudDeals: Deal[] = wishlistRows.map((row) => ({
                    id: row.game_id,
                    title: row.title,
                    store: row.store_name || "Store",
                    old: Number(row.normal_price) === 0 ? "FREE" : `$${Number(row.normal_price).toFixed(2)}`,
                    price: Number(row.current_price) === 0 ? "FREE" : `$${Number(row.current_price).toFixed(2)}`,
                    discount:
                        Number(row.normal_price) > 0
                            ? `-${Math.round(((Number(row.normal_price) - Number(row.current_price)) / Number(row.normal_price)) * 100)}%`
                            : "-100%",
                    image: row.thumb_url || "",
                    rating: 85,
                    dealUrl: row.deal_url || "",
                }))
                setDeals((prev) => {
                    const map = new Map(prev.map((d) => [d.id, d] as const))
                    cloudDeals.forEach((cd) => {
                        if (!map.has(cd.id)) map.set(cd.id, cd)
                    })
                    return Array.from(map.values())
                })
            }

            if (prefs) {
                if (prefs.currency === "EUR" || prefs.currency === "USD") {
                    setCurrency(prefs.currency)
                }
                if (Array.isArray(prefs.preferred_platforms)) {
                    setPlatforms(prefs.preferred_platforms)
                }
                if (typeof prefs.push_free_games === "boolean") {
                    setFreeAlerts(prefs.push_free_games)
                }
                if (typeof prefs.push_price_drops === "boolean") {
                    setPriceDrops(prefs.push_price_drops)
                }
            }
        }

        void loadUserCloudData()
    }, [user])

    const syncPreferencesToCloud = async (next: {
        currency?: Currency
        preferred_platforms?: string[]
        push_free_games?: boolean
        push_price_drops?: boolean
    }) => {
        if (!user) return
        await supabase.from("user_preferences").upsert({
            user_id: user.id,
            currency: next.currency ?? currency,
            preferred_platforms: next.preferred_platforms ?? platforms,
            push_free_games: next.push_free_games ?? freeAlerts,
            push_price_drops: next.push_price_drops ?? priceDrops,
            updated_at: new Date().toISOString(),
        })
    }

    useEffect(() => {
        const controller = new AbortController()
        const loadExchangeRate = async () => {
            try {
                const response = await fetch(
                    "https://open.er-api.com/v6/latest/USD",
                    { signal: controller.signal },
                )
                if (!response.ok) return
                const data = (await response.json()) as { rates?: { EUR?: number } }
                if (data.rates?.EUR && Number.isFinite(data.rates.EUR)) {
                    setUsdToEurRate(data.rates.EUR)
                }
            } catch (requestError) {
                if (
                    requestError instanceof DOMException &&
                    requestError.name === "AbortError"
                ) {
                    return
                }
            }
        }
        void loadExchangeRate()
        return () => controller.abort()
    }, [])

    useEffect(() => {
        const controller = new AbortController()

        const loadLiveData = async () => {
            try {
                const [dealsResponse, giveawaysResponse] = await Promise.all([
                    fetch(`${CHEAPSHARK_DEALS_URL}&pageSize=20&pageNumber=0`, {
                        signal: controller.signal,
                    }),
                    fetch(GAMERPOWER_GIVEAWAYS_URL, {
                        signal: controller.signal,
                    }).catch(() => null),
                ])

                if (!dealsResponse.ok) {
                    throw new Error("CheapShark is temporarily unavailable.")
                }

                const rawDeals = (await dealsResponse.json()) as CheapSharkDeal[]
                if (!Array.isArray(rawDeals)) {
                    throw new Error("CheapShark returned an unexpected response.")
                }
                const cheapSharkDeals = rawDeals.map((deal) =>
                    toDeal(deal, majorStoreNames),
                )
                let freeDeals: Deal[] = []

                if (giveawaysResponse?.ok) {
                    const giveaways =
                        (await giveawaysResponse.json()) as GamerPowerGiveaway[]
                    setGiveaway(giveaways[0] ?? null)
                    if (Array.isArray(giveaways)) {
                        freeDeals = giveaways.slice(0, 5).map(toGiveawayDeal)
                    }
                }

                const liveDeals = [...freeDeals, ...cheapSharkDeals]
                setDeals((prev) => {
                    const map = new Map(prev.map((d) => [d.id, d] as const))
                    liveDeals.forEach((ld) => map.set(ld.id, ld))
                    return Array.from(map.values())
                })
                setSelectedDeal((prev) => prev ?? liveDeals[0] ?? null)
            } catch (requestError) {
                if (
                    requestError instanceof DOMException &&
                    requestError.name === "AbortError"
                ) {
                    return
                }
                setError(
                    requestError instanceof Error
                        ? requestError.message
                        : "Live deals could not be loaded.",
                )
            } finally {
                setLoading(false)
            }
        }

        void loadLiveData()
        return () => controller.abort()
    }, [])

    const toggleSaved = async (id: string) => {
        const exists = savedIds.includes(id)
        setSavedIds((ids) =>
            exists ? ids.filter((savedId) => savedId !== id) : [...ids, id],
        )

        if (!user) return

        if (exists) {
            await supabase
                .from("wishlists")
                .delete()
                .eq("user_id", user.id)
                .eq("game_id", id)
        } else {
            const deal = deals.find((d) => d.id === id)
            if (!deal) return
            await supabase.from("wishlists").upsert(
                {
                    user_id: user.id,
                    game_id: deal.id,
                    title: deal.title,
                    store_name: deal.store,
                    thumb_url: deal.image,
                    normal_price: parseUsdPrice(deal.old),
                    current_price: parseUsdPrice(deal.price),
                    deal_url: deal.dealUrl,
                },
                { onConflict: "user_id,game_id" },
            )
        }
    }

    const saveAlertToCloud = async (
        deal: Deal,
        targetPrice: number,
        notifyOnlyFree: boolean,
    ) => {
        const exists = savedIds.includes(deal.id)
        if (!exists) {
            setSavedIds((ids) => [...ids, deal.id])
        }
        if (!user) return

        await supabase.from("wishlists").upsert(
            {
                user_id: user.id,
                game_id: deal.id,
                title: deal.title,
                store_name: deal.store,
                thumb_url: deal.image,
                normal_price: parseUsdPrice(deal.old),
                current_price: parseUsdPrice(deal.price),
                target_price: targetPrice,
                notify_only_free: notifyOnlyFree,
                deal_url: deal.dealUrl,
            },
            { onConflict: "user_id,game_id" },
        )
    }

    const openDeal = (deal: Deal) => {
        setSelectedDeal(deal)
        setActiveScreen("detail")
    }

    const openOutbound = (url: string, store: string) => {
        setOutboundClicks((current) => current + 1)
        window.open(
            buildAffiliateUrl(url, store, affiliateConfig),
            "_blank",
            "noopener,noreferrer",
        )
    }

    const mergeDeals = (incomingDeals: Deal[]) =>
        setDeals((currentDeals) => {
            const merged = new Map(
                currentDeals.map((deal) => [deal.id, deal] as const),
            )
            incomingDeals.forEach((deal) => merged.set(deal.id, deal))
            return Array.from(merged.values())
        })

    const notifications = useMemo<NotificationItem[]>(() => {
        const dealAlerts = deals.slice(0, 3).map((deal, index) => {
            return {
                id: `deal-${deal.id}`,
                title: deal.title,
                message:
                    deal.price === "FREE"
                        ? `is now FREE on ${deal.store}`
                        : `dropped to ${formatPrice(deal.price)} on ${deal.store}`,
                timestamp: ["12 min ago", "1 hour ago", "Yesterday"][index],
                image: deal.image,
            }
        })
        const giveawayAlert = giveaway
            ? [
                {
                    id: `giveaway-${giveaway.id}`,
                    title: "New Free Game",
                    message: `${giveaway.title} is free now on ${giveaway.platforms}`,
                    timestamp: "2 hours ago",
                    image: giveaway.thumbnail || giveaway.image,
                },
            ]
            : []
        return [...giveawayAlert, ...dealAlerts]
    }, [deals, formatPrice, giveaway])
    const unreadNotificationIds =
        readNotificationIds ??
        notifications.slice(0, 3).map((notification) => notification.id)

    return (
        <main className="app-shell">
            {activeScreen === "home" && (
                <HomeScreen
                    deals={deals}
                    formatPrice={formatPrice}
                    loading={loading}
                    error={error}
                    savedIds={savedIds}
                    notifications={notifications}
                    unreadIds={unreadNotificationIds}
                    onMarkAllRead={() => setReadNotificationIds([])}
                    onDealsLoaded={mergeDeals}
                    onToggleSaved={(id) => void toggleSaved(id)}
                    onOpenDeal={openDeal}
                    onNavigate={setActiveScreen}
                />
            )}
            {activeScreen === "detail" && (
                <DetailScreen
                    deal={selectedDeal}
                    currency={currency}
                    formatPrice={formatPrice}
                    saved={Boolean(selectedDeal && savedIds.includes(selectedDeal.id))}
                    onOpenOutbound={openOutbound}
                    onToggleSaved={() => selectedDeal && void toggleSaved(selectedDeal.id)}
                    onSaveAlertToCloud={(deal, target, onlyFree) =>
                        void saveAlertToCloud(deal, target, onlyFree)
                    }
                    onNavigate={setActiveScreen}
                />
            )}
            {activeScreen === "wishlist" && (
                <WishlistScreen
                    deals={deals}
                    formatPrice={formatPrice}
                    savedIds={savedIds}
                    notifications={notifications}
                    unreadIds={unreadNotificationIds}
                    onMarkAllRead={() => setReadNotificationIds([])}
                    onToggleSaved={(id) => void toggleSaved(id)}
                    onOpenDeal={openDeal}
                    onNavigate={setActiveScreen}
                />
            )}
            {activeScreen === "profile" && (
                <ProfileScreen
                    user={user}
                    currency={currency}
                    platforms={platforms}
                    freeAlerts={freeAlerts}
                    priceDrops={priceDrops}
                    affiliateConfig={affiliateConfig}
                    outboundClicks={outboundClicks}
                    onPlatformsChange={(next) => {
                        setPlatforms(next)
                        void syncPreferencesToCloud({ preferred_platforms: next })
                    }}
                    onFreeAlertsChange={(next) => {
                        setFreeAlerts(next)
                        void syncPreferencesToCloud({ push_free_games: next })
                    }}
                    onPriceDropsChange={(next) => {
                        setPriceDrops(next)
                        void syncPreferencesToCloud({ push_price_drops: next })
                    }}
                    onAffiliateConfigChange={setAffiliateConfig}
                    onCurrencyChange={(next) => {
                        setCurrency(next)
                        void syncPreferencesToCloud({ currency: next })
                    }}
                    onNavigate={setActiveScreen}
                />
            )}
        </main>
    )
}
