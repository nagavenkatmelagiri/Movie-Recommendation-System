package com.movie.recommendation.service;

import java.util.List;

import org.springframework.stereotype.Service;

import com.movie.recommendation.entity.ChatMessage;
import com.movie.recommendation.entity.User;
import com.movie.recommendation.repository.ChatMessageRepository;
import com.movie.recommendation.repository.UserRepository;

@Service
public class ChatMessageService {

    private final ChatMessageRepository chatMessageRepository;
    private final UserRepository userRepository;

    public ChatMessageService(ChatMessageRepository chatMessageRepository, UserRepository userRepository) {
        this.chatMessageRepository = chatMessageRepository;
        this.userRepository = userRepository;
    }

    public ChatMessage sendMessage(ChatMessage message) {
        if (message.getSenderName() == null || message.getSenderName().trim().isEmpty()) {
            userRepository.findById(message.getSenderId()).ifPresent(u -> message.setSenderName(u.getName()));
        }
        if (message.getReceiverName() == null || message.getReceiverName().trim().isEmpty()) {
            userRepository.findById(message.getReceiverId()).ifPresent(u -> message.setReceiverName(u.getName()));
        }
        return chatMessageRepository.save(message);
    }

    public List<ChatMessage> getConversation(Long user1, Long user2) {
        return chatMessageRepository.findConversation(user1, user2);
    }

    public List<ChatMessage> getRecentMessages(Long userId) {
        return chatMessageRepository.findBySenderIdOrReceiverIdOrderByCreatedAtDesc(userId, userId);
    }
}
