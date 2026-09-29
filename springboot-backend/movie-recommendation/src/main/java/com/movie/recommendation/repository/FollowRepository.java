package com.movie.recommendation.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import com.movie.recommendation.entity.Follow;

public interface FollowRepository extends JpaRepository<Follow, Long> {

    List<Follow> findByFollowerId(Long followerId);

    Optional<Follow> findByFollowerIdAndFollowingId(Long followerId, Long followingId);

    @Transactional
    void deleteByFollowerIdAndFollowingId(Long followerId, Long followingId);
}