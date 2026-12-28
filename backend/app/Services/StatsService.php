<?php

namespace App\Services;

use App\Enums\BookingStatus;
use App\Enums\OpportunitySource;
use App\Enums\OpportunityStage;
use App\Enums\VerificationStatus;
use App\Models\Booking;
use App\Models\Cleaner;
use App\Models\Customer;
use App\Models\Opportunity;
use App\Models\Review;
use Illuminate\Support\Collection;

class StatsService
{
    /**
     * @return array<string, mixed>
     */
    public function overview(): array
    {
        $completed = Booking::where('status', BookingStatus::Completed->value);

        return [
            'total_bookings' => Booking::count(),
            'today_scheduled' => Booking::whereDate('scheduled_date', today())
                ->whereNotIn('status', [BookingStatus::Cancelled->value])
                ->count(),
            'revenue' => round((float) (clone $completed)->sum('total_price'), 2),
            'collected' => round((float) (clone $completed)->where('is_paid', true)->sum('total_price'), 2),
            'active_jobs' => Booking::where('status', BookingStatus::InProgress->value)->count(),
            'customers' => Customer::count(),
            'staff_total' => Cleaner::count(),
            'staff_available' => Cleaner::where('is_available', true)
                ->where('verification_status', VerificationStatus::Verified->value)
                ->count(),
        ];
    }

    /**
     * Monthly revenue and booking counts for the last N months.
     *
     * @return array<int, array{month: string, label: string, revenue: float, bookings: int}>
     */
    public function revenueChart(int $months = 6): array
    {
        $start = now()->copy()->subMonths($months - 1)->startOfMonth();

        $bookings = Booking::where('scheduled_date', '>=', $start->toDateString())
            ->get(['scheduled_date', 'status', 'total_price']);

        $series = [];
        for ($i = 0; $i < $months; $i++) {
            $month = $start->copy()->addMonths($i);
            $key = $month->format('Y-m');

            $inMonth = $bookings->filter(fn (Booking $b) => $b->scheduled_date->format('Y-m') === $key);

            $series[] = [
                'month' => $key,
                'label' => $month->format('M Y'),
                'revenue' => round((float) $inMonth->where('status', BookingStatus::Completed->value)->sum('total_price'), 2),
                'bookings' => $inMonth->count(),
            ];
        }

        return $series;
    }

    /**
     * @return Collection<int, array{service: string, bookings: int, revenue: float}>
     */
    public function bookingsByService(): Collection
    {
        return Booking::query()
            ->with('service')
            ->get()
            ->groupBy('service_id')
            ->map(fn (Collection $group) => [
                'service' => $group->first()->service?->name ?? 'Unknown',
                'bookings' => $group->count(),
                'revenue' => round((float) $group->where('status', BookingStatus::Completed->value)->sum('total_price'), 2),
            ])
            ->sortByDesc('bookings')
            ->values();
    }

    /**
     * Booking counts grouped by status, in workflow order, for the status
     * breakdown chart. Every status appears even when its count is zero.
     *
     * @return array<int, array{status: string, label: string, bookings: int}>
     */
    public function bookingsByStatus(): array
    {
        $counts = Booking::query()
            ->selectRaw('status, COUNT(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        return array_map(fn (BookingStatus $status): array => [
            'status' => $status->value,
            'label' => $status->label(),
            'bookings' => (int) ($counts[$status->value] ?? 0),
        ], BookingStatus::cases());
    }

    /**
     * @return \Illuminate\Database\Eloquent\Collection<int, Booking>
     */
    public function todayJobs(): \Illuminate\Database\Eloquent\Collection
    {
        return Booking::query()
            ->with(['service', 'customer.user', 'cleaner.user'])
            ->whereDate('scheduled_date', today())
            ->whereNot('status', BookingStatus::Cancelled->value)
            ->orderBy('start_time')
            ->get();
    }

    /**
     * @return Collection<int, array{id: int, name: string|null, completed_jobs: int, rating: float}>
     */
    public function topCleaners(int $limit = 5): Collection
    {
        return Cleaner::query()
            ->with('user')
            ->orderByDesc('completed_jobs_count')
            ->orderByDesc('rating_avg')
            ->limit($limit)
            ->get()
            ->map(fn (Cleaner $c) => [
                'id' => $c->id,
                'name' => $c->user?->name,
                'completed_jobs' => $c->completed_jobs_count,
                'rating' => (float) $c->rating_avg,
            ]);
    }

    /**
     * Bookings needing attention: unassigned within 48h, reviews awaiting moderation.
     *
     * @return array<string, int>
     */
    public function alerts(): array
    {
        return [
            'unassigned_soon' => Booking::whereNull('cleaner_id')
                ->whereIn('status', [BookingStatus::Pending->value, BookingStatus::Confirmed->value])
                ->whereBetween('scheduled_date', [today()->toDateString(), today()->addDays(2)->toDateString()])
                ->count(),
            'reviews_awaiting' => Review::where('is_published', false)->count(),
            'overdue' => Booking::where('status', BookingStatus::Confirmed->value)
                ->whereDate('scheduled_date', '<', today())
                ->count(),
        ];
    }

    /**
     * The opportunity pipeline broken down by stage, in board order, with the
     * offline-conversion event each stage reports back to the ad platforms.
     *
     * @return array<int, array{stage: string, label: string, count: int, value: float, reports_as: string|null}>
     */
    public function pipeline(): array
    {
        $rows = Opportunity::query()
            ->selectRaw('stage, count(*) as count, coalesce(sum(value), 0) as value')
            ->groupBy('stage')
            ->get()
            ->keyBy('stage');

        return collect(OpportunityStage::cases())
            ->sortBy(fn (OpportunityStage $stage) => $stage->order())
            ->map(function (OpportunityStage $stage) use ($rows) {
                $row = $rows->get($stage->value);

                return [
                    'stage' => $stage->value,
                    'label' => $stage->label(),
                    'count' => (int) ($row->count ?? 0),
                    'value' => round((float) ($row->value ?? 0), 2),
                    'reports_as' => $stage->reportsAs(),
                ];
            })
            ->values()
            ->all();
    }

    /**
     * This month's leads grouped by acquisition source, with the click id each
     * source is tracked by, how many were won, and the revenue they produced.
     *
     * @return array<int, array{source: string, label: string, click_id: string, leads: int, won: int, revenue: float}>
     */
    public function attribution(): array
    {
        $opportunities = Opportunity::thisMonth()->get(['source', 'stage', 'value']);

        return collect(OpportunitySource::cases())
            ->map(function (OpportunitySource $source) use ($opportunities) {
                $group = $opportunities->where('source', $source);
                $won = $group->filter(fn (Opportunity $o) => $o->stage->isWon());

                return [
                    'source' => $source->value,
                    'label' => $source->label(),
                    'click_id' => $source->clickIdField() ?? 'none',
                    'leads' => $group->count(),
                    'won' => $won->count(),
                    'revenue' => round((float) $won->sum('value'), 2),
                ];
            })
            ->filter(fn (array $row) => $row['leads'] > 0)
            ->values()
            ->all();
    }

    /**
     * Response-time service levels plus this month's win metrics, mirroring the
     * dashboard's "Response times" and "Won opportunities" tiles.
     *
     * @return array<string, mixed>
     */
    public function leadMetrics(): array
    {
        $openStages = array_map(
            fn (OpportunityStage $stage) => $stage->value,
            array_filter(OpportunityStage::cases(), fn (OpportunityStage $stage) => $stage->isOpen()),
        );

        $openLeads = Opportunity::whereIn('stage', $openStages)->count();
        $awaiting = Opportunity::whereIn('stage', $openStages)->whereNull('first_response_at');
        $awaitingCount = (clone $awaiting)->count();
        $oldestWaitStart = (clone $awaiting)->min('created_at');

        $responded = Opportunity::whereNotNull('first_response_at')->get(['created_at', 'first_response_at']);
        $durations = $responded
            ->map(fn (Opportunity $o) => abs($o->created_at->diffInMinutes($o->first_response_at)))
            ->sort()
            ->values();

        $wonThisMonth = Opportunity::thisMonth()
            ->whereIn('stage', [OpportunityStage::Won->value, OpportunityStage::JobDone->value]);
        $wonCount = (clone $wonThisMonth)->count();
        $wonValue = round((float) (clone $wonThisMonth)->sum('value'), 2);
        $enquiriesThisMonth = Opportunity::thisMonth()->count();

        return [
            'awaiting_first_reply' => $awaitingCount,
            'open_leads' => $openLeads,
            'oldest_wait_days' => $oldestWaitStart ? (int) abs(now()->diffInDays($oldestWaitStart)) : 0,
            'median_response_minutes' => $this->median($durations),
            'responded_count' => $responded->count(),
            'won_count' => $wonCount,
            'won_value' => $wonValue,
            'enquiries_this_month' => $enquiriesThisMonth,
            'won_rate' => $enquiriesThisMonth > 0 ? (int) round($wonCount / $enquiriesThisMonth * 100) : 0,
        ];
    }

    /**
     * Median of an already-sorted numeric collection, rounded to a whole number.
     *
     * @param  Collection<int, int|float>  $sorted
     */
    private function median(Collection $sorted): int
    {
        $count = $sorted->count();

        if ($count === 0) {
            return 0;
        }

        $middle = intdiv($count, 2);

        if ($count % 2 === 0) {
            return (int) round(($sorted[$middle - 1] + $sorted[$middle]) / 2);
        }

        return (int) round($sorted[$middle]);
    }
}
