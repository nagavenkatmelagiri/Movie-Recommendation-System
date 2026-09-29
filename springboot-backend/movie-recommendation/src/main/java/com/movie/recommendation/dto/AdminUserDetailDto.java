package com.movie.recommendation.dto;

import java.util.List;

import com.movie.recommendation.entity.ChatMessage;
import com.movie.recommendation.entity.Rating;
import com.movie.recommendation.entity.User;

public class AdminUserDetailDto {
    private User user;
    private List<Rating> ratings;
    private List<WatchlistDto> watchlist;
    private List<User> followedFriends;
    private List<ChatMessage> recentMessages;
    private long totalRatings;
    private double averageRating;

    public AdminUserDetailDto() {}

    public User getUser() {
        return user;
    }

    public void setUser(User user) {
        this.user = user;
    }

    public List<Rating> getRatings() {
        return ratings;
    }

    public void setRatings(List<Rating> ratings) {
        this.ratings = ratings;
    }

    public List<WatchlistDto> getWatchlist() {
        return watchlist;
    }

    public void setWatchlist(List<WatchlistDto> watchlist) {
        this.watchlist = watchlist;
    }

    public List<User> getFollowedFriends() {
        return followedFriends;
    }

    public void setFollowedFriends(List<User> followedFriends) {
        this.followedFriends = followedFriends;
    }

    public List<ChatMessage> getRecentMessages() {
        return recentMessages;
    }

    public void setRecentMessages(List<ChatMessage> recentMessages) {
        this.recentMessages = recentMessages;
    }

    public long getTotalRatings() {
        return totalRatings;
    }

    public void setTotalRatings(long totalRatings) {
        this.totalRatings = totalRatings;
    }

    public double getAverageRating() {
        return averageRating;
    }

    public void setAverageRating(double averageRating) {
        this.averageRating = averageRating;
    }
}
