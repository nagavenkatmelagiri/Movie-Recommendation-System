package com.movie.recommendation.controller;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.movie.recommendation.dto.AdminStatsDto;
import com.movie.recommendation.dto.AdminUserDetailDto;
import com.movie.recommendation.dto.AdminUserSummaryDto;
import com.movie.recommendation.service.AdminService;

@RestController
@RequestMapping("/admin")
@CrossOrigin
public class AdminController {

    private final AdminService adminService;

    public AdminController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping("/users")
    public List<AdminUserSummaryDto> getAllUsersSummary() {
        return adminService.getAllUsersSummary();
    }

    @GetMapping("/users/{userId}")
    public ResponseEntity<AdminUserDetailDto> getUserDetails(@PathVariable Long userId) {
        AdminUserDetailDto detail = adminService.getUserDetails(userId);
        if (detail == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(detail);
    }

    @GetMapping("/stats")
    public AdminStatsDto getAdminStats() {
        return adminService.getAdminStats();
    }

    @org.springframework.web.bind.annotation.PutMapping("/users/{userId}/role")
    public ResponseEntity<com.movie.recommendation.entity.User> updateUserRole(
            @PathVariable Long userId,
            @org.springframework.web.bind.annotation.RequestBody java.util.Map<String, String> body) {
        String role = body.get("role");
        com.movie.recommendation.entity.User updated = adminService.updateUserRole(userId, role);
        if (updated == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(updated);
    }

    @org.springframework.web.bind.annotation.DeleteMapping("/users/{userId}")
    public ResponseEntity<Void> deleteUser(@PathVariable Long userId) {
        boolean deleted = adminService.deleteUser(userId);
        return deleted ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    @org.springframework.web.bind.annotation.PostMapping("/movies")
    public ResponseEntity<com.movie.recommendation.entity.Movie> addMovie(
            @org.springframework.web.bind.annotation.RequestBody com.movie.recommendation.entity.Movie movie) {
        com.movie.recommendation.entity.Movie saved = adminService.addMovie(movie);
        return ResponseEntity.ok(saved);
    }

    @org.springframework.web.bind.annotation.DeleteMapping("/movies/{movieId}")
    public ResponseEntity<Void> deleteMovie(@PathVariable Long movieId) {
        boolean deleted = adminService.deleteMovie(movieId);
        return deleted ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }
}
