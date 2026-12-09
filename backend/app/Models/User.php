<?php

namespace App\Models;

use App\Enums\UserRole;
use App\Notifications\ResetPasswordNotification;
use App\Notifications\VerifyEmailNotification;
use Database\Factories\UserFactory;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

#[Fillable(['name', 'email', 'phone', 'password', 'role', 'avatar_path', 'is_active', 'last_login_at', 'email_verified_at'])]
#[Hidden(['password', 'remember_token', 'email_active'])]
class User extends Authenticatable implements MustVerifyEmail
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable, SoftDeletes;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
            'role' => UserRole::class,
        ];
    }

    /**
     * The customer's primary profile, used by the self-service portal. One login
     * may own several profiles (see {@see customers()}); the oldest is primary.
     */
    public function customer(): HasOne
    {
        return $this->hasOne(Customer::class)->oldestOfMany();
    }

    public function customers(): HasMany
    {
        return $this->hasMany(Customer::class);
    }

    public function cleaner(): HasOne
    {
        return $this->hasOne(Cleaner::class);
    }

    public function isSuperAdmin(): bool
    {
        return $this->role === UserRole::SuperAdmin;
    }

    public function isAdmin(): bool
    {
        return $this->role === UserRole::Admin;
    }

    public function isAdministrative(): bool
    {
        return $this->role->isAdministrative();
    }

    public function isCleaner(): bool
    {
        return $this->role === UserRole::Cleaner;
    }

    public function isCustomer(): bool
    {
        return $this->role === UserRole::Customer;
    }

    /**
     * Release this login once it has no remaining customer or cleaner profiles:
     * deactivate it and soft-delete it, which frees its email for reuse. A login
     * shared by several live profiles (the same person's separate sites) is left
     * untouched so those profiles keep working. Call after deleting a profile.
     */
    public function releaseIfProfileless(): void
    {
        if ($this->customers()->exists() || $this->cleaner()->exists()) {
            return;
        }

        $this->forceFill(['is_active' => false])->save();
        $this->delete();
    }

    public function initials(): string
    {
        return collect(explode(' ', trim($this->name)))
            ->filter()
            ->take(2)
            ->map(fn (string $part): string => mb_strtoupper(mb_substr($part, 0, 1)))
            ->implode('');
    }

    public function sendPasswordResetNotification(#[\SensitiveParameter] $token): void
    {
        $this->notify(new ResetPasswordNotification($token));
    }

    public function sendEmailVerificationNotification(): void
    {
        $this->notify(new VerifyEmailNotification);
    }
}
