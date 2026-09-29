package com.movie.recommendation.dto;

public class WatchlistRequest {

    private Long userId;
    private Long movieId;
    private String status; // PLAN_TO_WATCH, WATCHING, COMPLETED, FAVORITE
    private String notes;
    private Integer userRating;

    public WatchlistRequest() {}

    public WatchlistRequest(Long userId, Long movieId, String status, String notes, Integer userRating) {
        this.userId = userId;
        this.movieId = movieId;
        this.status = status;
        this.notes = notes;
        this.userRating = userRating;
    }

    public Long getUserId() { return userId; }
    public void setUserId(Long userId) { this.userId = userId; }

    public Long getMovieId() { return movieId; }
    public void setMovieId(Long movieId) { this.movieId = movieId; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }

    public Integer getUserRating() { return userRating; }
    public void setUserRating(Integer userRating) { this.userRating = userRating; }
}
