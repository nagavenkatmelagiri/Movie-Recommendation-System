package com.movie.recommendation.dto;

import java.util.Map;

public class AdminStatsDto {
    private long totalUsers;
    private long totalMovies;
    private long totalRatings;
    private long totalWatchlistEntries;
    private long totalMessages;
    private double systemAverageRating;
    private Map<String, Long> genreDistribution;

    public AdminStatsDto() {}

    public long getTotalUsers() {
        return totalUsers;
    }

    public void setTotalUsers(long totalUsers) {
        this.totalUsers = totalUsers;
    }

    public long getTotalMovies() {
        return totalMovies;
    }

    public void setTotalMovies(long totalMovies) {
        this.totalMovies = totalMovies;
    }

    public long getTotalRatings() {
        return totalRatings;
    }

    public void setTotalRatings(long totalRatings) {
        this.totalRatings = totalRatings;
    }

    public long getTotalWatchlistEntries() {
        return totalWatchlistEntries;
    }

    public void setTotalWatchlistEntries(long totalWatchlistEntries) {
        this.totalWatchlistEntries = totalWatchlistEntries;
    }

    public long getTotalMessages() {
        return totalMessages;
    }

    public void setTotalMessages(long totalMessages) {
        this.totalMessages = totalMessages;
    }

    public double getSystemAverageRating() {
        return systemAverageRating;
    }

    public void setSystemAverageRating(double systemAverageRating) {
        this.systemAverageRating = systemAverageRating;
    }

    public Map<String, Long> getGenreDistribution() {
        return genreDistribution;
    }

    public void setGenreDistribution(Map<String, Long> genreDistribution) {
        this.genreDistribution = genreDistribution;
    }
}
