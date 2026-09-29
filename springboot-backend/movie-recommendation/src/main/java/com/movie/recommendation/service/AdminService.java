package com.movie.recommendation.service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.stereotype.Service;

import com.movie.recommendation.dto.AdminStatsDto;
import com.movie.recommendation.dto.AdminUserDetailDto;
import com.movie.recommendation.dto.AdminUserSummaryDto;
import com.movie.recommendation.dto.WatchlistDto;
import com.movie.recommendation.entity.ChatMessage;
import com.movie.recommendation.entity.Movie;
import com.movie.recommendation.entity.Rating;
import com.movie.recommendation.entity.User;
import com.movie.recommendation.repository.ChatMessageRepository;
import com.movie.recommendation.repository.FollowRepository;
import com.movie.recommendation.repository.MovieRepository;
import com.movie.recommendation.repository.RatingRepository;
import com.movie.recommendation.repository.UserRepository;
import com.movie.recommendation.repository.WatchlistRepository;

@Service
public class AdminService {

    private final UserRepository userRepository;
    private final RatingRepository ratingRepository;
    private final WatchlistRepository watchlistRepository;
    private final MovieRepository movieRepository;
    private final FollowRepository followRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final WatchlistService watchlistService;
    private final FollowService followService;

    public AdminService(
            UserRepository userRepository,
            RatingRepository ratingRepository,
            WatchlistRepository watchlistRepository,
            MovieRepository movieRepository,
            FollowRepository followRepository,
            ChatMessageRepository chatMessageRepository,
            WatchlistService watchlistService,
            FollowService followService) {
        this.userRepository = userRepository;
        this.ratingRepository = ratingRepository;
        this.watchlistRepository = watchlistRepository;
        this.movieRepository = movieRepository;
        this.followRepository = followRepository;
        this.chatMessageRepository = chatMessageRepository;
        this.watchlistService = watchlistService;
        this.followService = followService;
    }

    public List<AdminUserSummaryDto> getAllUsersSummary() {
        List<User> users = userRepository.findAll();
        List<AdminUserSummaryDto> summaries = new ArrayList<>();

        for (User u : users) {
            AdminUserSummaryDto dto = new AdminUserSummaryDto();
            dto.setUserId(u.getUserId());
            dto.setName(u.getName());
            dto.setEmail(u.getEmail());
            dto.setRole(u.getRole() != null ? u.getRole() : "USER");

            List<Rating> userRatings = ratingRepository.findByUser_UserId(u.getUserId());
            dto.setRatingsCount(userRatings.size());

            double avg = userRatings.stream()
                    .mapToInt(Rating::getScore)
                    .average()
                    .orElse(0.0);
            dto.setAverageRatingGiven(Math.round(avg * 10.0) / 10.0);

            long watchlistCount = watchlistRepository.findByUserId(u.getUserId()).size();
            dto.setWatchlistCount(watchlistCount);

            long followingCount = followRepository.findByFollowerId(u.getUserId()).size();
            dto.setFollowingCount(followingCount);

            summaries.add(dto);
        }

        return summaries;
    }

    public AdminUserDetailDto getUserDetails(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) {
            return null;
        }

        AdminUserDetailDto detail = new AdminUserDetailDto();
        detail.setUser(user);

        List<Rating> ratings = ratingRepository.findByUser_UserId(userId);
        detail.setRatings(ratings);
        detail.setTotalRatings(ratings.size());

        double avg = ratings.stream()
                .mapToInt(Rating::getScore)
                .average()
                .orElse(0.0);
        detail.setAverageRating(Math.round(avg * 10.0) / 10.0);

        List<WatchlistDto> watchlistDtos = watchlistService.getWatchlistDtos(userId);
        detail.setWatchlist(watchlistDtos);

        List<User> friends = followService.getFriends(userId);
        detail.setFollowedFriends(friends);

        List<ChatMessage> messages = chatMessageRepository.findBySenderIdOrReceiverIdOrderByCreatedAtDesc(userId, userId);
        detail.setRecentMessages(messages != null && messages.size() > 15 ? messages.subList(0, 15) : messages);

        return detail;
    }

    public AdminStatsDto getAdminStats() {
        AdminStatsDto stats = new AdminStatsDto();

        long totalUsers = userRepository.count();
        long totalMovies = movieRepository.count();
        long totalRatings = ratingRepository.count();
        long totalWatchlist = watchlistRepository.count();
        long totalMessages = chatMessageRepository.count();

        stats.setTotalUsers(totalUsers);
        stats.setTotalMovies(totalMovies);
        stats.setTotalRatings(totalRatings);
        stats.setTotalWatchlistEntries(totalWatchlist);
        stats.setTotalMessages(totalMessages);

        List<Rating> allRatings = ratingRepository.findAll();
        double avgRating = allRatings.stream()
                .mapToInt(Rating::getScore)
                .average()
                .orElse(0.0);
        stats.setSystemAverageRating(Math.round(avgRating * 10.0) / 10.0);

        List<Movie> movies = movieRepository.findAll();
        Map<String, Long> genreCount = new HashMap<>();
        for (Movie m : movies) {
            if (m.getGenre() != null && !m.getGenre().trim().isEmpty()) {
                String[] parts = m.getGenre().split("[\\|,]+");
                for (String p : parts) {
                    String clean = p.trim();
                    if (!clean.isEmpty()) {
                        genreCount.put(clean, genreCount.getOrDefault(clean, 0L) + 1);
                    }
                }
            }
        }
        stats.setGenreDistribution(genreCount);

        return stats;
    }

    public User updateUserRole(Long userId, String newRole) {
        User user = userRepository.findById(userId).orElse(null);
        if (user != null) {
            user.setRole(newRole != null ? newRole.toUpperCase() : "USER");
            return userRepository.save(user);
        }
        return null;
    }

    public boolean deleteUser(Long userId) {
        if (userRepository.existsById(userId)) {
            userRepository.deleteById(userId);
            return true;
        }
        return false;
    }

    public Movie addMovie(Movie movie) {
        if (movie.getTitle() == null || movie.getTitle().trim().isEmpty()) {
            throw new IllegalArgumentException("Movie title is required");
        }
        return movieRepository.save(movie);
    }

    public boolean deleteMovie(Long movieId) {
        if (movieRepository.existsById(movieId)) {
            movieRepository.deleteById(movieId);
            return true;
        }
        return false;
    }
}
