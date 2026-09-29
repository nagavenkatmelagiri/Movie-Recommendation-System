package com.movie.recommendation.dto;

public class AdminUserSummaryDto {
    private Long userId;
    private String name;
    private String email;
    private String role;
    private long ratingsCount;
    private double averageRatingGiven;
    private long watchlistCount;
    private long followingCount;

    public AdminUserSummaryDto() {}

    public Long getUserId() {
        return userId;
    }

    public void setUserId(Long userId) {
        this.userId = userId;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getRole() {
        return role;
    }

    public void setRole(String role) {
        this.role = role;
    }

    public long getRatingsCount() {
        return ratingsCount;
    }

    public void setRatingsCount(long ratingsCount) {
        this.ratingsCount = ratingsCount;
    }

    public double getAverageRatingGiven() {
        return averageRatingGiven;
    }

    public void setAverageRatingGiven(double averageRatingGiven) {
        this.averageRatingGiven = averageRatingGiven;
    }

    public long getWatchlistCount() {
        return watchlistCount;
    }

    public void setWatchlistCount(long watchlistCount) {
        this.watchlistCount = watchlistCount;
    }

    public long getFollowingCount() {
        return followingCount;
    }

    public void setFollowingCount(long followingCount) {
        this.followingCount = followingCount;
    }
}
