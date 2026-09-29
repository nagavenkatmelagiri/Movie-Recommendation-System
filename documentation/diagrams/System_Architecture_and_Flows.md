# MovieZone — System Architecture, Diagrams & Workflow Specifications

This document contains comprehensive visual diagrams, data flows, sequence workflows, and architectural blueprints for the **MovieZone Full-Stack Movie Recommendation System**.

---

## 1. High-Level System Architecture Diagram

The system employs a decoupled, containerized **3-Tier Microservices Architecture**:
- **Presentation Tier**: React 18 Single Page Application (SPA) powered by Vite, Tailwind/Cinematic CSS, and Axios.
- **Gateway & Business Logic Tier**: Java 17 Spring Boot REST API Gateway managing authentication, watchlists, ratings, social feeds, and proxying ML requests.
- **Machine Learning & Intelligence Tier**: Python 3.10+ FastAPI engine utilizing Scikit-Learn (TF-IDF, Cosine Similarity) over the MovieLens-1M dataset.
- **Data Persistence Tier**: PostgreSQL 15 relational database storing users, ratings, movie records, watchlists, and social relationships.
- **External Integration Tier**: TMDB (The Movie Database) API for dynamic poster/backdrop metadata and YouTube Iframe API for trailer playback.

```mermaid
graph TB
    subgraph Client_Layer ["1. Presentation Layer (Frontend)"]
        UI["React 18 SPA (Vite)<br/>• Dashboard & Mood Recommender<br/>• Catalog Explorer & Filters<br/>• Watchlist Manager<br/>• Movie Details & Trailer Modal"]
    end

    subgraph Gateway_Layer ["2. Application & API Gateway Layer (Spring Boot)"]
        SB["Spring Boot REST API (Port 8080)<br/>• Security & JWT Authentication Filter<br/>• MovieController<br/>• RatingController<br/>• WatchlistController<br/>• FollowController<br/>• ML Proxy Gateway Controller"]
    end

    subgraph ML_Layer ["3. ML Intelligence Service (FastAPI)"]
        FA["Python FastAPI Engine (Port 8000)<br/>• Hybrid Recommender Engine<br/>• Collaborative Filtering (User-User Cosine Similarity)<br/>• Content-Based Filtering (TF-IDF Genre Vectors)<br/>• Natural Language AI Mood Matcher"]
        ML_DATA[("MovieLens-1M Dataset<br/>• 1,000,000+ Ratings<br/>• 3,900+ Movies<br/>• 6,000+ Users")]
    end

    subgraph Data_Layer ["4. Persistence Layer (PostgreSQL)"]
        DB[("PostgreSQL 15 Database<br/>• users table<br/>• movies table<br/>• ratings table<br/>• watchlists table<br/>• follows table")]
    end

    subgraph External_APIs ["5. External Media & Services"]
        TMDB["TMDB REST API<br/>(Posters, Backdrops, Summaries)"]
        YT["YouTube Video Embeds<br/>(Official Trailers)"]
        CDN["Curated Static Image CDN<br/>(Zero-latency verified posters)"]
    end

    %% Interactions
    UI -->|"HTTP / REST API (JSON + JWT)"| SB
    UI -->|"Direct External Queries / Fallback"| TMDB
    UI -->|"Embed Trailer Iframe"| YT
    UI -->|"Static Poster URLs"| CDN

    SB -->|"JPA / Hibernate (SQL)"| DB
    SB -->|"HTTP REST Proxy (/ml/*)"| FA

    FA -->|"Reads & Indexes"| ML_DATA
```

---

## 2. Use Case Diagram

```mermaid
graph LR
    actor Guest as "👤 Guest / Visitor"
    actor User as "🎬 Registered User"
    actor Admin as "🛡️ System / Admin"
    actor ML as "🤖 ML Engine"

    subgraph System_Boundary ["MovieZone Recommendation Platform"]
        UC1["Register / Login (JWT)"]
        UC2["Browse Movie Catalog & Filters"]
        UC3["Search by Keyword & Genre"]
        UC4["Get Personalized Hybrid Recommendations"]
        UC5["Use AI Smart Mood Matcher"]
        UC6["Watch Official YouTube Trailers"]
        UC7["Rate Movies (1-5 Stars) & Write Reviews"]
        UC8["Manage Watchlists (Status, Notes)"]
        UC9["Follow Friends & View Social Feed"]
        UC10["Manage Movie Records"]
        UC11["Compute Model Matrices (TF-IDF & Cosine)"]
    end

    Guest --> UC1
    Guest --> UC2
    Guest --> UC3

    User --> UC2
    User --> UC3
    User --> UC4
    User --> UC5
    User --> UC6
    User --> UC7
    User --> UC8
    User --> UC9

    Admin --> UC10

    ML --> UC4
    ML --> UC5
    ML --> UC11
```

---

## 3. Data Flow Diagrams (DFD)

### DFD Level 0 (Context Diagram)

```mermaid
graph TD
    UserEntity["👤 User / Client App"]
    SystemProcess(("0.0 MovieZone Recommendation System"))
    ExternalTMDB["🎬 TMDB / YouTube APIs"]
    MLDataset[("MovieLens Dataset")]
    PostgresDB[("PostgreSQL Database")]

    UserEntity -->|"Credentials, Ratings, Mood Prompts, Watchlist updates"| SystemProcess
    SystemProcess -->|"Personalized picks, Movie Catalog, Trailers, Watchlist state"| UserEntity

    SystemProcess -->|"Query Title & Metadata"| ExternalTMDB
    ExternalTMDB -->|"Poster image URLs, Backdrop images, Video IDs"| SystemProcess

    SystemProcess -->|"User Interaction & Matrix Training"| MLDataset
    MLDataset -->|"Similarity Matrices & Feature Vectors"| SystemProcess

    SystemProcess -->|"CRUD Queries & User State"| PostgresDB
    PostgresDB -->|"Persisted Records (Users, Ratings, Watchlists)"| SystemProcess
```

### DFD Level 1 (Decomposition Diagram)

```mermaid
graph TD
    User["👤 Client (React SPA)"]

    P1(("1.0 Authentication & User Service"))
    P2(("2.0 Movie Catalog & Search Service"))
    P3(("3.0 Recommendation & Mood Matcher Engine"))
    P4(("4.0 Rating & Social Review Service"))
    P5(("5.0 Watchlist Management Service"))
    P6(("6.0 Media Enrichment Service"))

    D1[("D1: Users Store")]
    D2[("D2: Movies Store")]
    D3[("D3: Ratings Store")]
    D4[("D4: Watchlist Store")]
    D5[("D5: Follows Store")]
    D6[("D6: MovieLens Matrix Data")]

    EXT_TMDB["TMDB & YouTube API"]

    %% Auth Flow
    User -->|"1. Submit Register / Login"| P1
    P1 <-->|"Validate Credentials / Read & Write"| D1
    P1 -->|"Return JWT Auth Token"| User

    %% Catalog Flow
    User -->|"2. Browse / Search Movies"| P2
    P2 <-->|"Fetch Catalog Data"| D2
    P2 -->|"Movie List & Filters"| User

    %% Recommendation Flow
    User -->|"3. Request Recs / Input Mood Prompt"| P3
    P3 <-->|"Fetch User History & Ratings"| D3
    P3 <-->|"Compute Cosine & TF-IDF Vectors"| D6
    P3 -->|"Top Recommended Movies + Match Scores"| User

    %% Ratings Flow
    User -->|"4. Submit Rating & Review"| P4
    P4 -->|"Save Rating Record"| D3
    P4 <-->|"Fetch Friends Activity"| D5
    P4 -->|"Rating Confirmation & Social Feed"| User

    %% Watchlist Flow
    User -->|"5. Add / Update Watchlist Item"| P5
    P5 <-->|"CRUD Watchlist Entries"| D4
    P5 -->|"Updated Watchlist"| User

    %% Media Enrichment Flow
    P2 -->|"6. Query Posters/Trailers"| P6
    P6 <-->|"Fetch Video Keys & Posters"| EXT_TMDB
    P6 -->|"Enriched Card Metadata"| User
```

---

## 4. Sequence Diagrams

### 4.1 Hybrid Recommendation Generation Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as 👤 User
    participant React as 💻 React Frontend
    participant Gateway as ☕ Spring Boot Gateway (8080)
    participant FastAPI as 🤖 FastAPI ML Service (8000)
    participant DB as 🐘 PostgreSQL DB
    participant TMDB as 🌐 TMDB / YouTube API

    User->>React: Opens Dashboard (User ID: 12)
    React->>Gateway: GET /ml/12 (Bearer JWT)
    Gateway->>FastAPI: GET /recommend/12
    
    rect rgb(30, 30, 60)
        Note over FastAPI: Collaborative Filtering Step:
        FastAPI->>FastAPI: Compute Cosine Similarity with User-User Matrix
        Note over FastAPI: Content-Based Filtering Step:
        FastAPI->>FastAPI: Calculate TF-IDF Genre Similarity for Top Rated Movies
        Note over FastAPI: Hybrid Fusion:
        FastAPI->>FastAPI: Score = α(Collab_Score) + (1-α)(Content_Score)
    end
    
    FastAPI-->>Gateway: Return Top-N Recommended Movies JSON
    Gateway-->>React: Forward Recommendations Data

    loop For Each Recommended Movie
        React->>React: Check LocalStorage Cache
        alt Cache Miss
            React->>TMDB: GET /3/search/movie?query={Title}
            TMDB-->>React: Poster Path & Backdrop Path
            React->>TMDB: GET /3/movie/{id}/videos
            TMDB-->>React: YouTube Trailer Key
            React->>React: Save in LocalStorage Cache
        end
    end

    React-->>User: Render Personalized Dashboard with Cinematic Cards
```

### 4.2 Smart AI Mood Matcher Workflow

```mermaid
sequenceDiagram
    autonumber
    actor User as 👤 User
    participant React as 💻 React Frontend
    participant Gateway as ☕ Spring Boot Gateway (8080)
    participant FastAPI as 🤖 FastAPI ML Service (8000)

    User->>React: Enters prompt "Dark psychological thriller with suspense"
    React->>Gateway: POST /ml/ai-recommend {prompt, top_n: 8}
    Gateway->>FastAPI: POST /ai-recommend {prompt, top_n: 8}
    
    rect rgb(30, 30, 60)
        Note over FastAPI: Vectorize prompt using trained TF-IDF Vectorizer
        Note over FastAPI: Compute Cosine Similarity between prompt vector & movie corpus
        Note over FastAPI: Rank & filter movies with match confidence percentage
    end

    FastAPI-->>Gateway: Array of matched movies + match score + rationale
    Gateway-->>React: Forward Response JSON
    React-->>User: Display Dynamic "✨ Recommended For Your Mood" Carousel
```

### 4.3 Watchlist & Rating Save Workflow

```mermaid
sequenceDiagram
    autonumber
    actor User as 👤 User
    participant Modal as 🎬 Movie Detail Modal
    participant Gateway as ☕ Spring Boot Gateway (8080)
    participant DB as 🐘 PostgreSQL DB

    User->>Modal: Selects Status "WATCHING", gives 5 Stars, writes Note
    User->>Modal: Clicks "💾 Save Status & Notes"
    
    par Save Watchlist
        Modal->>Gateway: POST /watchlist {userId, movieId, status, notes, rating}
        Gateway->>DB: INSERT / UPDATE INTO watchlists
        DB-->>Gateway: 200 OK
    and Save Rating
        Modal->>Gateway: POST /ratings {userId, movieId, score: 5, reviewText: "..."}
        Gateway->>DB: INSERT / UPDATE INTO ratings
        DB-->>Gateway: 200 OK
    end

    Gateway-->>Modal: Success Confirmation
    Modal-->>User: Show "✓ Saved to Watchlist!" toast notification
```

---

## 5. Relational Database ER Schema Specification

```mermaid
erDiagram
    USERS ||--o{ RATINGS : "submits"
    USERS ||--o{ WATCHLIST : "creates"
    USERS ||--o{ FOLLOWS : "follows"
    MOVIES ||--o{ RATINGS : "receives"
    MOVIES ||--o{ WATCHLIST : "saved_in"

    USERS {
        bigint user_id PK
        varchar name
        varchar email UK
        varchar password
        varchar role
        timestamp created_at
    }

    MOVIES {
        bigint movie_id PK
        varchar title
        varchar genre
        integer release_year
        numeric average_rating
        varchar poster_url
    }

    RATINGS {
        bigint rating_id PK
        bigint user_id FK
        bigint movie_id FK
        numeric score
        varchar review_text
        timestamp timestamp
    }

    WATCHLIST {
        bigint id PK
        bigint user_id FK
        bigint movie_id FK
        varchar status
        text notes
        integer user_rating
        timestamp created_at
        timestamp updated_at
    }

    FOLLOWS {
        bigint id PK
        bigint follower_id FK
        bigint following_id FK
        timestamp created_at
    }
```
