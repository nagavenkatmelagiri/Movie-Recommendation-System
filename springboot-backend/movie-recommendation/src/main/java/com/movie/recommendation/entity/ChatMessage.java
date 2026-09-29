package com.movie.recommendation.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDateTime;

@Entity
@Table(name = "chat_messages")
public class ChatMessage {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long senderId;
    private String senderName;

    private Long receiverId;
    private String receiverName;

    @Column(length = 2000)
    private String message;

    // Optional Attached Movie Info for sharing
    private Long sharedMovieId;
    private String sharedMovieTitle;
    private String sharedMovieGenre;
    private String sharedMoviePoster;

    // Optional Shared List Type (e.g. "WATCHLIST", "FAVORITES", "TOP_PICKS")
    private String sharedListType;

    private LocalDateTime createdAt = LocalDateTime.now();

    public Long getId() {
        return id;
    }

    public Long getSenderId() {
        return senderId;
    }

    public void setSenderId(Long senderId) {
        this.senderId = senderId;
    }

    public String getSenderName() {
        return senderName;
    }

    public void setSenderName(String senderName) {
        this.senderName = senderName;
    }

    public Long getReceiverId() {
        return receiverId;
    }

    public void setReceiverId(Long receiverId) {
        this.receiverId = receiverId;
    }

    public String getReceiverName() {
        return receiverName;
    }

    public void setReceiverName(String receiverName) {
        this.receiverName = receiverName;
    }

    public String getMessage() {
        return message;
    }

    public void setMessage(String message) {
        this.message = message;
    }

    public Long getSharedMovieId() {
        return sharedMovieId;
    }

    public void setSharedMovieId(Long sharedMovieId) {
        this.sharedMovieId = sharedMovieId;
    }

    public String getSharedMovieTitle() {
        return sharedMovieTitle;
    }

    public void setSharedMovieTitle(String sharedMovieTitle) {
        this.sharedMovieTitle = sharedMovieTitle;
    }

    public String getSharedMovieGenre() {
        return sharedMovieGenre;
    }

    public void setSharedMovieGenre(String sharedMovieGenre) {
        this.sharedMovieGenre = sharedMovieGenre;
    }

    public String getSharedMoviePoster() {
        return sharedMoviePoster;
    }

    public void setSharedMoviePoster(String sharedMoviePoster) {
        this.sharedMoviePoster = sharedMoviePoster;
    }

    public String getSharedListType() {
        return sharedListType;
    }

    public void setSharedListType(String sharedListType) {
        this.sharedListType = sharedListType;
    }

    public LocalDateTime getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(LocalDateTime createdAt) {
        this.createdAt = createdAt;
    }
}
