export function subscriptionAllowed(status: string, trialEnds: Date | null, paidThrough: Date | null, graceDays: number, now = Date.now()): boolean {
    if (status === 'suspended' || status === 'cancelled')
        return false;
    if (status === 'trial')
        return !!trialEnds && trialEnds.getTime() > now;
    if (status === 'active' || status === 'past_due')
        return !!paidThrough && paidThrough.getTime() + graceDays * 86400000 > now;
    return false;
}
export function validId(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
