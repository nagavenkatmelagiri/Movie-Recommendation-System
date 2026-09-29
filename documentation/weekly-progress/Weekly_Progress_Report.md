# MovieZone — Weekly Progress Reports & Project Diary

This document provides a structured week-by-week development record and capstone milestones log for the **MovieZone Full-Stack Movie Recommendation System**.

---

## Progress Tracking Summary Table

| Week # | Phase / Milestone | Key Focus Area | Deliverable Status |
| :---: | :--- | :--- | :---: |
| **Week 1** | Project Ideation & Feasibility | Problem Definition, Scope & Feasibility Study | Completed ✅ |
| **Week 2** | Requirements & Dataset Analysis | SRS Formulation & MovieLens-1M Dataset Exploration | Completed ✅ |
| **Week 3** | System Architecture & Database Design | ER Modeling, 3-Tier Microservice Blueprint & Schema | Completed ✅ |
| **Week 4** | ML Algorithm Research & Prototyping | Collaborative vs. Content-Based Jupyter Experiments | Completed ✅ |
| **Week 5** | FastAPI ML Service Development | Fast Matrix Computation, TF-IDF Vectors & Cosine Similarity | Completed ✅ |
| **Week 6** | AI Mood Matcher & NLP Implementation | Natural Language Prompt Matcher & Confidence Scoring | Completed ✅ |
| **Week 7** | Spring Boot Gateway & Security | JWT Auth, BCrypt, Security Filters & REST Controllers | Completed ✅ |
| **Week 8** | Spring Boot Domain Services & DB Integration | PostgreSQL JPA Repositories (Ratings, Watchlists, Movies) | Completed ✅ |
| **Week 9** | React SPA Setup & Cinematic Dark UI | Vite Setup, Component Hierarchy, Navigation & Glassmorphism | Completed ✅ |
| **Week 10** | External Media Integration & Caching | TMDB API, YouTube Trailer Embeds & Resilient Fallbacks | Completed ✅ |
| **Week 11** | Integration, Testing & Bug Fixing | End-to-End Microservices Testing, CORS & Test Cases Matrix | Completed ✅ |
| **Week 12** | Containerization, Docs & Final Evaluation | Docker Compose Setup, Comprehensive Documentation & Defense | Completed ✅ |

---

## Detailed Weekly Development Logs

### 📅 Week 1: Project Initiation & Problem Definition
* **Milestone**: Project Proposal & Scope Approval
* **Tasks Completed**:
  * Formulated the project domain: Intelligent Hybrid Movie Recommendation with Natural Language Mood Matching.
  * Conducted an extensive review of existing streaming platforms (Netflix, IMDb, Letterboxd) and identified key gaps: cold-start limitations, lack of vibe/mood-based search, and fragmented trailer previews.
  * Performed technical, economic, and operational feasibility analysis.
* **Challenges & Solutions**:
  * *Challenge*: Selecting an appropriate benchmark dataset with sufficient ratings and metadata.
  * *Solution*: Selected the GroupLens MovieLens-1M dataset containing 1,000,209 ratings across 3,900 movies and 6,040 users.

---

### 📅 Week 2: Requirement Analysis & Dataset Preprocessing
* **Milestone**: Software Requirements Specification (SRS) & Data Cleaning
* **Tasks Completed**:
  * Defined functional requirements (User Authentication, Hybrid Recommendations, Mood Matcher, Watchlist, Social Feed).
  * Defined non-functional requirements (sub-100ms latency, high availability, security).
  * Extracted and parsed `movies.dat`, `ratings.dat`, and `users.dat` into structured Pandas DataFrames.
  * Handled missing fields, extracted release years using regex (`\((\d{4})\)\s*$`), and split multi-genre strings.
* **Challenges & Solutions**:
  * *Challenge*: Datasets were separated by double-colon delimiters (`::`) with latin1 encoding.
  * *Solution*: Configured custom python engine parsers in Pandas with `sep="::"` and `encoding="latin1"`.

---

### 📅 Week 3: System Architecture & Relational Database Design
* **Milestone**: High-Level Architecture & PostgreSQL Schema
* **Tasks Completed**:
  * Designed the decoupled 3-tier microservices architecture (React SPA + Spring Boot Gateway + FastAPI ML Service + PostgreSQL).
  * Created Entity-Relationship (ER) diagrams and table schemas for `users`, `movies`, `ratings`, `watchlists`, and `follows`.
  * Configured PostgreSQL 15 connection parameters and foreign key cascade behaviors.
* **Challenges & Solutions**:
  * *Challenge*: Deciding whether to store movie catalog data in PostgreSQL or query directly from the ML service.
  * *Solution*: Synced core movie records in PostgreSQL for transactional integrity while caching matrices in FastAPI memory for speed.

---

### 📅 Week 4: Machine Learning Prototyping & Exploration
* **Milestone**: Jupyter Notebook Model Experiments
* **Tasks Completed**:
  * Implemented and evaluated standalone User-User Collaborative Filtering using Cosine Similarity.
  * Implemented and evaluated Content-Based Filtering using TF-IDF vectorization over movie genres.
  * Tested hybrid blending algorithms to observe precision improvements and cold-start handling.
* **Challenges & Solutions**:
  * *Challenge*: Pure collaborative filtering failed completely on test user profiles with 0 ratings.
  * *Solution*: Implemented automatic fallback to popularity and content-based genre scoring when user history is absent.

---

### 📅 Week 5: Python FastAPI Microservice Development
* **Milestone**: Production ML API Service (`recommender.py` & `app.py`)
* **Tasks Completed**:
  * Built FastAPI endpoints: `GET /recommend/{user_id}`, `GET /search`, and `POST /ai-recommend`.
  * Precomputed the User-Movie rating pivot table ($6040 \times 3900$) and Cosine Similarity matrix at server startup for zero-latency inference.
  * Integrated Uvicorn ASGI web server on port 8000.
* **Challenges & Solutions**:
  * *Challenge*: High RAM usage and slow matrix re-computation per request.
  * *Solution*: Cached precomputed similarity DataFrames globally during startup, reducing request latency to <25ms.

---

### 📅 Week 6: AI Smart Mood Matcher & NLP Implementation
* **Milestone**: Natural Language Prompt Matcher Engine
* **Tasks Completed**:
  * Built the TF-IDF vector space model across combined movie title and genre tokens.
  * Implemented prompt vectorization and cosine distance matching for natural language queries.
  * Added match percentage calibration ($78\% - 99\%$) and dynamic rationale text (e.g. *"Matches your vibe: mind-bending..."*).
  * Designed mood presets for quick selection (*Mind-Bending Sci-Fi*, *Cozy Feel-Good*, *90s Nostalgia*, *Dark Mystery*, *Romance*).

---

### 📅 Week 7: Spring Boot API Gateway & JWT Security
* **Milestone**: Secure Backend Gateway & Authentication
* **Tasks Completed**:
  * Configured Spring Boot 3.2 with Spring Security 6 and JJWT.
  * Created `AuthController` with `/auth/register` and `/auth/login` endpoints.
  * Implemented `JwtAuthenticationFilter` and BCrypt password encryption.
  * Built reverse proxy controller (`RecommendationController`) forwarding `/ml/*` requests to the FastAPI service.
* **Challenges & Solutions**:
  * *Challenge*: Handling CORS pre-flight requests between React (`localhost:5173`) and Spring Boot (`localhost:8080`).
  * *Solution*: Configured global `CorsConfigurationSource` permitting required headers and HTTP methods.

---

### 📅 Week 8: Spring Boot Domain Services & Persistence
* **Milestone**: Full CRUD Controllers & PostgreSQL Repositories
* **Tasks Completed**:
  * Implemented `MovieController`, `RatingController`, `WatchlistController`, `UserController`, and `FollowController`.
  * Built Spring Data JPA repositories with custom queries for average ratings and friend social feeds.
  * Added watchlist status lifecycle (`PLAN_TO_WATCH`, `WATCHING`, `COMPLETED`, `FAVORITE`).

---

### 📅 Week 9: React Frontend & Cinematic Dark UI
* **Milestone**: React 18 SPA with Vite & Glassmorphism Design
* **Tasks Completed**:
  * Set up React 18 with Vite, React Router DOM, and Axios.
  * Implemented full-page views: `DashboardView`, `MoviesView`, `WatchlistView`, `AuthView`, and `FriendsActivity`.
  * Designed custom cinematic CSS with glowing buttons, star rating widgets, and glassmorphism cards.
  * Added Quick Demo Guest Login for instant evaluation.

---

### 📅 Week 10: Media Enrichment, YouTube Trailers & Fallback System
* **Milestone**: TMDB Poster API & YouTube Player Integration
* **Tasks Completed**:
  * Developed `tmdbService.js` to dynamically fetch movie posters and backdrops from TMDB API.
  * Integrated YouTube Iframe embed player inside `MovieDetailModal` for HD trailer viewing.
  * Built a 3-tier fallback hierarchy:
    1. Dynamic TMDB / YouTube API with browser `localStorage` caching.
    2. Curated direct poster and trailer maps for top catalog titles.
    3. Deterministic CSS linear gradient cards with genre badges.
* **Challenges & Solutions**:
  * *Challenge*: TMDB API keys might not be provided in offline evaluation environments.
  * *Solution*: Implemented verified CDN maps and CSS gradients so all media renders reliably regardless of network keys.

---

### 📅 Week 11: End-to-End Integration & System Testing
* **Milestone**: Quality Assurance, Bug Fixing & Test Matrix Execution
* **Tasks Completed**:
  * Executed comprehensive test scenarios (TC-01 through TC-09): Authentication, ML inference, Mood Matcher, Star Ratings, Watchlist updates, and Trailer playback.
  * Fixed edge cases in watchlist removal and user ID synchronization.
  * Tested responsiveness across desktop, tablet, and mobile screen viewports.

---

### 📅 Week 12: Docker Containerization, Documentation & Capstone Wrap-up
* **Milestone**: Production Docker Compose & Final Documentation Suite
* **Tasks Completed**:
  * Created multi-stage Dockerfiles for React (Nginx), Spring Boot (Eclipse Temurin JDK), and Python FastAPI.
  * Assembled `docker-compose.yml` orchestrating PostgreSQL, ML Service, Backend Gateway, and Frontend.
  * Authored complete project documentation:
    * `documentation/diagrams/System_Architecture_and_Flows.md`
    * `documentation/synopsis/Project_Synopsis.md`
    * `documentation/report/Project_Report.md`
    * `documentation/ppt/Project_Presentation.md`
    * `documentation/weekly-progress/Weekly_Progress_Report.md`
  * Prepared project defense and demonstration artifacts.
