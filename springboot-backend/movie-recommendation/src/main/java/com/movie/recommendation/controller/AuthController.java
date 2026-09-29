package com.movie.recommendation.controller;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.movie.recommendation.dto.AuthResponse;
import com.movie.recommendation.dto.LoginRequest;
import com.movie.recommendation.dto.RegisterRequest;
import com.movie.recommendation.entity.User;
import com.movie.recommendation.repository.UserRepository;
import com.movie.recommendation.security.JwtUtil;

@RestController
@RequestMapping("/auth")
public class AuthController {

    private final UserRepository userRepository;
    private final JwtUtil jwtUtil;
    private final PasswordEncoder passwordEncoder;

    public AuthController(UserRepository userRepository, JwtUtil jwtUtil, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.jwtUtil = jwtUtil;
        this.passwordEncoder = passwordEncoder;
    }

    @PostMapping("/register")
    public String register(@RequestBody RegisterRequest request) {
        if (request.getEmail() == null || request.getEmail().trim().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Email is required.");
        }

        if (request.getPassword() == null || request.getPassword().trim().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password is required.");
        }

        User existingUser = userRepository.findByEmail(request.getEmail().trim());
        if (existingUser != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email is already registered.");
        }

        User user = new User();
        user.setName(request.getName() != null ? request.getName().trim() : "User");
        user.setEmail(request.getEmail().trim());
        user.setPassword(passwordEncoder.encode(request.getPassword().trim()));
        user.setRole("USER");

        userRepository.save(user);
        return "User registered successfully";
    }

    @PostMapping("/login")
    public AuthResponse login(@RequestBody LoginRequest request) {
        if (request.getEmail() == null || request.getPassword() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Email and password are required.");
        }

        User user = userRepository.findByEmail(request.getEmail().trim());

        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid email or password.");
        }

        boolean passwordMatches = passwordEncoder.matches(request.getPassword().trim(), user.getPassword());

        // Legacy plain-text fallback check with automatic BCrypt upgrade
        if (!passwordMatches && user.getPassword().equals(request.getPassword().trim())) {
            passwordMatches = true;
            user.setPassword(passwordEncoder.encode(request.getPassword().trim()));
            userRepository.save(user);
        }

        if (!passwordMatches) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Incorrect password.");
        }

        String token = jwtUtil.generateToken(user.getEmail());
        String role = user.getRole() != null ? user.getRole() : "USER";
        return new AuthResponse(token, user.getUserId(), user.getName(), user.getEmail(), role);
    }
}
