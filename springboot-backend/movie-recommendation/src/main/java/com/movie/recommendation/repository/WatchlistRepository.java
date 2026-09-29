package com.movie.recommendation.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import com.movie.recommendation.entity.Watchlist;

public interface WatchlistRepository extends JpaRepository<Watchlist, Long> {

    List<Watchlist> findByUserId(Long userId);

    List<Watchlist> findByUserIdAndStatus(Long userId, String status);

    Optional<Watchlist> findByUserIdAndMovieId(Long userId, Long movieId);

    @Transactional
    void deleteByUserIdAndMovieId(Long userId, Long movieId);
}