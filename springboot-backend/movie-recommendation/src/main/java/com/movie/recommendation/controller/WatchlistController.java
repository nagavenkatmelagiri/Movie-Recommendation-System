package com.movie.recommendation.controller;

import java.util.List;

import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.movie.recommendation.dto.WatchlistDto;
import com.movie.recommendation.dto.WatchlistRequest;
import com.movie.recommendation.entity.Watchlist;
import com.movie.recommendation.service.WatchlistService;

@RestController
@RequestMapping("/watchlist")
@CrossOrigin
public class WatchlistController {

    private final WatchlistService watchlistService;

    public WatchlistController(WatchlistService watchlistService) {
        this.watchlistService = watchlistService;
    }

    @PostMapping
    public WatchlistDto saveWatchlist(@RequestBody WatchlistRequest request) {
        return watchlistService.saveOrUpdate(request);
    }

    @PutMapping
    public WatchlistDto updateWatchlist(@RequestBody WatchlistRequest request) {
        return watchlistService.saveOrUpdate(request);
    }

    @PostMapping("/{userId}/{movieId}")
    public Watchlist addToWatchlist(
            @PathVariable Long userId,
            @PathVariable Long movieId) {
        return watchlistService.addToWatchlist(userId, movieId);
    }

    @DeleteMapping("/{userId}/{movieId}")
    public void removeFromWatchlist(
            @PathVariable Long userId,
            @PathVariable Long movieId) {
        watchlistService.removeFromWatchlist(userId, movieId);
    }

    @GetMapping("/{userId}")
    public List<WatchlistDto> getWatchlist(@PathVariable Long userId) {
        return watchlistService.getWatchlistDtos(userId);
    }

    @GetMapping("/{userId}/status/{status}")
    public List<WatchlistDto> getWatchlistByStatus(
            @PathVariable Long userId,
            @PathVariable String status) {
        return watchlistService.getWatchlistDtosByStatus(userId, status);
    }
}