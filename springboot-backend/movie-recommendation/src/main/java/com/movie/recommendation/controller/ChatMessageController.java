package com.movie.recommendation.controller;

import java.util.List;

import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.movie.recommendation.entity.ChatMessage;
import com.movie.recommendation.service.ChatMessageService;

@RestController
@RequestMapping("/messages")
@CrossOrigin
public class ChatMessageController {

    private final ChatMessageService chatMessageService;

    public ChatMessageController(ChatMessageService chatMessageService) {
        this.chatMessageService = chatMessageService;
    }

    @PostMapping
    public ChatMessage sendMessage(@RequestBody ChatMessage message) {
        return chatMessageService.sendMessage(message);
    }

    @GetMapping("/{user1}/{user2}")
    public List<ChatMessage> getConversation(@PathVariable Long user1, @PathVariable Long user2) {
        return chatMessageService.getConversation(user1, user2);
    }

    @GetMapping("/user/{userId}")
    public List<ChatMessage> getRecentMessages(@PathVariable Long userId) {
        return chatMessageService.getRecentMessages(userId);
    }
}
