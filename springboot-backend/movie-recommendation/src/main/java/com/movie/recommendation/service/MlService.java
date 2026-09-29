package com.movie.recommendation.service;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;
import java.net.URI;

@Service
public class MlService {

    private final RestTemplate restTemplate;

    @Value("${ml.service.url:http://localhost:8000}")
    private String mlServiceUrl;

    public MlService() {
        this.restTemplate = new RestTemplate();
    }

    public List<Map<String, Object>> getRecommendations(Long userId) {
        String baseUrl = (mlServiceUrl != null && !mlServiceUrl.trim().isEmpty()) ? mlServiceUrl.trim() : "http://localhost:8000";
        String url = baseUrl + "/recommend/" + userId;

        try {
            ResponseEntity<List<Map<String, Object>>> response = restTemplate.exchange(
                    url,
                    HttpMethod.GET,
                    null,
                    new ParameterizedTypeReference<List<Map<String, Object>>>() {}
            );
            return response.getBody() != null ? response.getBody() : List.of();
        } catch (Exception e) {
            System.err.println("Error calling ML getRecommendations: " + e.getMessage());
            return List.of();
        }
    }

    public List<Map<String, Object>> searchMovies(String query) {
        String baseUrl = (mlServiceUrl != null && !mlServiceUrl.trim().isEmpty()) ? mlServiceUrl.trim() : "http://localhost:8000";
        URI uri = UriComponentsBuilder
                .fromUriString(baseUrl)
                .path("/search")
                .queryParam("q", query)
                .build()
                .encode()
                .toUri();

        try {
            ResponseEntity<List<Map<String, Object>>> response = restTemplate.exchange(
                    uri,
                    HttpMethod.GET,
                    null,
                    new ParameterizedTypeReference<List<Map<String, Object>>>() {}
            );
            return response.getBody() != null ? response.getBody() : List.of();
        } catch (Exception e) {
            System.err.println("Error calling ML searchMovies: " + e.getMessage());
            return List.of();
        }
    }

    public List<Map<String, Object>> recommendByPrompt(Map<String, Object> body) {
        String baseUrl = (mlServiceUrl != null && !mlServiceUrl.trim().isEmpty()) ? mlServiceUrl.trim() : "http://localhost:8000";
        String url = baseUrl + "/ai-recommend";
        try {
            org.springframework.http.HttpHeaders headers = new org.springframework.http.HttpHeaders();
            headers.setContentType(org.springframework.http.MediaType.APPLICATION_JSON);
            org.springframework.http.HttpEntity<Map<String, Object>> entity = new org.springframework.http.HttpEntity<>(body, headers);

            ResponseEntity<List<Map<String, Object>>> response = restTemplate.exchange(
                    url,
                    HttpMethod.POST,
                    entity,
                    new ParameterizedTypeReference<List<Map<String, Object>>>() {}
            );
            return response.getBody() != null ? response.getBody() : List.of();
        } catch (Exception e) {
            System.err.println("Error calling Python AI recommendation engine: " + e.getMessage());
            return List.of();
        }
    }
}