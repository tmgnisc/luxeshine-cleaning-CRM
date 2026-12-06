{{--
  Branded transactional email for all booking lifecycle events. Driven by the
  structured payload built in App\Notifications\BookingNotification. Rendered
  with Laravel's themed mail components so it inherits the LuxeShine styling.

  @var string             $heading
  @var string             $greeting
  @var array<int,string>  $intro
  @var array<int,string>  $outro
  @var array{label:string,url:string}|null                           $cta
  @var array<int,array{label:string,value:string}>|null              $summary
  @var array{name:string,meta:?string,bio:?string,avatar_url:?string,initials:string}|null $cleaner
--}}
<x-mail::message>
# {{ $heading }}

{{ $greeting }}

@foreach ($intro as $line)
{{ $line }}

@endforeach
@if (! empty($summary))
<table class="ls-summary" cellpadding="0" cellspacing="0" role="presentation">
@foreach ($summary as $row)
<tr>
<td class="ls-label">{{ $row['label'] }}</td>
<td class="ls-value">{!! nl2br(e($row['value'])) !!}</td>
</tr>
@endforeach
</table>
@endif
@isset($cleaner)
<table class="ls-cleaner" cellpadding="0" cellspacing="0" role="presentation">
<tr>
<td width="72" valign="top">
@if (! empty($cleaner['avatar_url']))
<img src="{{ $cleaner['avatar_url'] }}" alt="{{ $cleaner['name'] }}" class="ls-avatar" width="56" height="56">
@else
<span class="ls-avatar-fallback">{{ $cleaner['initials'] }}</span>
@endif
</td>
<td valign="top">
<p class="ls-cleaner-name">{{ $cleaner['name'] }}</p>
@if (! empty($cleaner['meta']))
<p class="ls-cleaner-meta">{{ $cleaner['meta'] }}</p>
@endif
@if (! empty($cleaner['bio']))
<p class="ls-cleaner-bio">{{ $cleaner['bio'] }}</p>
@endif
</td>
</tr>
</table>
@endisset
@isset($cta)
<x-mail::button :url="$cta['url']" color="primary">
{{ $cta['label'] }}
</x-mail::button>
@endisset
@foreach ($outro as $line)
{{ $line }}

@endforeach
Warm regards,<br>
{{ config('app.name') }}
</x-mail::message>
