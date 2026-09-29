package com.movie.recommendation.service;

import java.util.List;

import org.springframework.stereotype.Service;

import com.movie.recommendation.entity.Follow;
import com.movie.recommendation.entity.User;
import com.movie.recommendation.repository.FollowRepository;
import com.movie.recommendation.repository.UserRepository;

@Service
public class FollowService {

    private final FollowRepository followRepository;
    private final UserRepository userRepository;

    public FollowService(FollowRepository followRepository, UserRepository userRepository) {
        this.followRepository = followRepository;
        this.userRepository = userRepository;
    }

    public Follow followUser(Long followerId, Long followingId) {
        return followRepository.findByFollowerIdAndFollowingId(followerId, followingId)
                .orElseGet(() -> {
                    Follow follow = new Follow();
                    follow.setFollowerId(followerId);
                    follow.setFollowingId(followingId);
                    return followRepository.save(follow);
                });
    }

    public void unfollowUser(Long followerId, Long followingId) {
        followRepository.deleteByFollowerIdAndFollowingId(followerId, followingId);
    }

    public boolean isFollowing(Long followerId, Long followingId) {
        return followRepository.findByFollowerIdAndFollowingId(followerId, followingId).isPresent();
    }

    public List<Follow> getFollowing(Long userId) {
        return followRepository.findByFollowerId(userId);
    }

    public List<User> getFriends(Long userId) {
        List<Follow> follows = followRepository.findByFollowerId(userId);
        List<Long> followingIds = follows.stream().map(Follow::getFollowingId).toList();
        return userRepository.findAllById(followingIds);
    }
}