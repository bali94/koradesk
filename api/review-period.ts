export function validReviewDate(value: unknown): value is string {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
        return false;
    const date = new Date(value + 'T00:00:00Z');
    return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && Number(value.slice(0, 4)) >= 2000 && Number(value.slice(0, 4)) <= 2100;
}
export function reviewPeriod(period: string, value: string): {
    start: string;
    end: string;
} {
    let start: string;
    if (period === 'day')
        start = value;
    else if (period === 'month' && /^\d{4}-\d{2}$/.test(value))
        start = value + '-01';
    else if (period === 'year' && /^\d{4}$/.test(value))
        start = value + '-01-01';
    else
        throw new Error('Période invalide');
    if (!validReviewDate(start))
        throw new Error('Date invalide');
    const end = new Date(start + 'T00:00:00Z');
    if (period === 'day')
        end.setUTCDate(end.getUTCDate() + 1);
    if (period === 'month')
        end.setUTCMonth(end.getUTCMonth() + 1);
    if (period === 'year')
        end.setUTCFullYear(end.getUTCFullYear() + 1);
    return {
        start, end: end.toISOString().slice(0, 10)
    };
}
