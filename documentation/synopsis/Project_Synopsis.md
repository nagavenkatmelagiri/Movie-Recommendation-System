# Project Synopsis: MovieZone — Smart Full-Stack Movie Recommendation System

---

## 1. Project Title
**MovieZone: An Intelligent Hybrid Movie Recommendation & Discovery Platform with Natural Language Mood Matching and Social Analytics**

---

## 2. Executive Summary / Abstract
With thousands of films released annually and massive streaming catalogs available, users face severe **choice paralysis** and information overload. Traditional recommender systems suffer from the *cold-start problem*, lack intuitive mood-based filtering, and fail to provide rich interactive media previews. 

**MovieZone** is a full-stack, microservices-based cinematic discovery platform designed to solve these challenges. Built on a dataset of over **1,000,000 ratings**, **3,900 movies**, and **6,000 users** (MovieLens-1M), the platform integrates:
1. **Hybrid Recommendation Engine**: Combining User-User Collaborative Filtering (Cosine Similarity) and Content-Based Filtering (TF-IDF genre vectors).
2. **Smart AI Mood Matcher**: Real-time natural language query parser allowing users to describe vibes, feelings, or themes (e.g. *"heartwarming 90s comedy"* or *"mind-bending sci-fi with plot twists"*).
3. **Interactive Media Enrichment**: Live movie poster fetching and YouTube Official Trailer playback inside high-performance modal drawers.
4. **Social Discovery & Custom Watchlists**: Rating history, user reviews, customizable watchlist status queues (*Plan to Watch*, *Watching*, *Completed*, *Favorites*), and friends' activity tracking.

---

## 3. Problem Statement & Motivation
Existing commercial movie platforms often present significant limitations:
* **Over-reliance on Popularity**: Basic sorting algorithms continuously recommend blockbuster titles, neglecting personalized niche preferences.
* **Cold-Start Vulnerability**: New users with zero or few ratings receive poor recommendations under pure collaborative filtering.
* **Rigid Search Interfaces**: Users are constrained to strict genre dropdowns and cannot query films using contextual emotions or thematic descriptions.
* **Disjointed User Experience**: Users frequently have to leave recommendation sites to find trailers, reviews, and high-quality posters on third-party sites like YouTube or IMDb.

**MovieZone** overcomes these issues by deploying a weighted hybrid recommendation algorithm with content fallback, natural language TF-IDF prompt matching, and integrated streaming media previews.

---

## 4. Objectives of the Project
* **Objective 1: Intelligent Personalization** — Design and train a high-accuracy hybrid machine learning engine combining collaborative and content-based recommendation strategies.
* **Objective 2: Natural Language Mood Matching** — Implement a prompt-driven search mechanism that vectorizes user moods and maps them semantically to film characteristics.
* **Objective 3: Robust Decoupled Microservices Architecture** — Build a scalable 3-tier system with React 18, Java Spring Boot REST Gateway, Python FastAPI ML Microservice, and PostgreSQL.
* **Objective 4: Comprehensive Media & Watchlist Management** — Deliver a cinematic UI with YouTube trailer streaming, TMDB poster caching, dynamic multi-category watchlists, and social rating feeds.
* **Objective 5: High Performance & Scalability** — Enable fast sub-100ms response times through in-memory matrix computation and client-side `localStorage` caching.

---

## 5. Existing System vs. Proposed System

| Feature / Metric | Existing System (Traditional Portals) | Proposed System (MovieZone) |
| :--- | :--- | :--- |
| **Recommendation Technique** | Pure popularity or single-model Collaborative Filtering | **Hybrid Matrix Fusion** (User-User Cosine Similarity + TF-IDF Genre Content Filtering) |
| **Cold-Start Handling** | Fails or returns blank suggestions for new users | **Content & Mood Fallback** provides immediate high-quality recommendations |
| **Search Mechanism** | Strict keyword/exact title matching | **AI Smart Mood Matcher** supporting free-form descriptive prompts |
| **Media Experience** | Static text and basic images | **Dynamic High-Res Posters, Banner Art, and HD YouTube Embedded Trailers** |
| **Social & Watchlist** | Basic bookmarking | **Multi-state Watchlist** (*Watching*, *Completed*, *Favorite*), private reviews & friends feed |
| **Architecture** | Monolithic, heavy server coupling | **Decoupled Microservices** (React SPA + Spring Boot Gateway + FastAPI ML Service) |

---

## 6. System Architecture & Modules

### Module 1: Presentation & UI Layer (React + Vite)
* Modern cinematic dark-mode interface with glassmorphism visual styling.
* Interactive star-rating widget, multi-filter catalog explorer, and AI mood prompt input with preset mood chips.
* Reusable movie detail modal with embedded HD YouTube trailer playback and TMDB poster caching.

### Module 2: Enterprise API Gateway (Java Spring Boot)
* Role-based JWT security authentication (`/auth/register`, `/auth/login`).
* RESTful CRUD controllers for movies, ratings, watchlists, users, and social following.
* Resilient HTTP proxy routing client requests seamlessly to the ML microservice.

### Module 3: Machine Learning Microservice (Python FastAPI)
* Precomputed User-Movie interaction matrix and Cosine Similarity matrix on 1M ratings.
* TF-IDF feature extraction over movie genres and synopsis tokens.
* Real-time `/ai-recommend` endpoint calculating cosine distance between prompt embeddings and movie feature vectors.

### Module 4: Persistence & Data Layer (PostgreSQL 15)
* Normalized relational schema (`users`, `movies`, `ratings`, `watchlists`, `follows`).
* Foreign-key integrity, transactional consistency, and fast indexing on user IDs and movie IDs.

---

## 7. Technology Stack & Specifications

### 7.1 Software Requirements
* **Operating System**: Windows 10/11, macOS, or Linux (Ubuntu 22.04 LTS)
* **Frontend**: React 18, Vite 5, Axios, React Router DOM, CSS3 / Glassmorphism
* **Backend Gateway**: Java 17+, Spring Boot 3.x, Spring Data JPA, Spring Security, JWT (jjwt)
* **Machine Learning Engine**: Python 3.10+, FastAPI, Uvicorn, Scikit-Learn, Pandas, NumPy
* **Database**: PostgreSQL 15 / H2 Database
* **Containerization & Deployment**: Docker, Docker Compose
* **External APIs**: The Movie Database (TMDB) API, YouTube Iframe API

### 7.2 Hardware Requirements
* **Processor**: Intel Core i5 / AMD Ryzen 5 (quad-core 2.4 GHz or higher)
* **Memory (RAM)**: Minimum 8 GB (16 GB Recommended for dataset matrix indexing)
* **Storage**: 10 GB free disk space (for dataset, PostgreSQL data, and Docker images)
* **Network**: Broadband Internet connection (for TMDB posters & YouTube video streaming)

---

## 8. Feasibility Analysis
* **Technical Feasibility**: The technology stack (React, Spring Boot, FastAPI, PostgreSQL) is mature, scalable, and well-supported with extensive libraries (Scikit-learn, JPA).
* **Operational Feasibility**: The intuitive UI requires zero user training. Responsive design supports desktop, tablet, and mobile browsers.
* **Economic Feasibility**: Built entirely on open-source frameworks, public APIs (TMDB free tier), and open datasets (GroupLens MovieLens-1M), keeping operational costs near zero.

---

## 9. Expected Outcomes & Deliverables
1. Production-ready full-stack web application with responsive cinematic dark-themed UI.
2. Fully trained and evaluated hybrid recommendation algorithms capable of sub-second inference.
3. Natural Language mood matching feature for zero-effort discovery.
4. Complete project documentation suite including diagrams, SRS, comprehensive report, slide deck, and weekly development logs.
