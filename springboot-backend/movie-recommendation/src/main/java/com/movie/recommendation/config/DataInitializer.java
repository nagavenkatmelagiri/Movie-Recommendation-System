package com.movie.recommendation.config;

import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import com.movie.recommendation.entity.Movie;
import com.movie.recommendation.entity.Rating;
import com.movie.recommendation.entity.User;
import com.movie.recommendation.repository.MovieRepository;
import com.movie.recommendation.repository.RatingRepository;
import com.movie.recommendation.repository.UserRepository;

@Component
public class DataInitializer implements CommandLineRunner {

    private final MovieRepository movieRepository;
    private final UserRepository userRepository;
    private final RatingRepository ratingRepository;
    private final PasswordEncoder passwordEncoder;

    public DataInitializer(MovieRepository movieRepository,
                           UserRepository userRepository,
                           RatingRepository ratingRepository,
                           PasswordEncoder passwordEncoder) {
        this.movieRepository = movieRepository;
        this.userRepository = userRepository;
        this.ratingRepository = ratingRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    public void run(String... args) throws Exception {
        // 1. Ensure Default Admin Account exists
        User adminUser = userRepository.findByEmail("admin@moviezone.com");
        if (adminUser == null) {
            adminUser = new User();
            adminUser.setName("System Administrator");
            adminUser.setEmail("admin@moviezone.com");
            adminUser.setPassword(passwordEncoder.encode("admin123"));
            adminUser.setRole("ADMIN");
            userRepository.save(adminUser);
            System.out.println("✅ Seeded Admin Account: admin@moviezone.com / admin123");
        }

        // 2. Ensure Default Guest User Account exists
        User demoUser = userRepository.findByEmail("guest@moviezone.com");
        if (demoUser == null) {
            demoUser = new User();
            demoUser.setName("Demo Cinephile");
            demoUser.setEmail("guest@moviezone.com");
            demoUser.setRole("USER");
        }
        demoUser.setPassword(passwordEncoder.encode("guest123"));
        demoUser = userRepository.save(demoUser);
        System.out.println("✅ Seeded Guest Account: guest@moviezone.com / guest123");

        if (movieRepository.count() > 0) {
            System.out.println("Database already contains " + movieRepository.count() + " movies. Skipping seed.");
            return;
        }

        // Initial curated movie titles
        String[][] initialMovies = {
            {"Inception", "Sci-Fi|Action|Thriller", "2010"},
            {"The Dark Knight", "Action|Crime|Drama", "2008"},
            {"Interstellar", "Sci-Fi|Adventure|Drama", "2014"},
            {"Pulp Fiction", "Crime|Drama", "1994"},
            {"The Matrix", "Sci-Fi|Action", "1999"},
            {"Toy Story", "Animation|Children's|Comedy", "1995"},
            {"Forrest Gump", "Drama|Romance", "1994"},
            {"The Shawshank Redemption", "Drama", "1994"},
            {"Fight Club", "Drama|Thriller", "1999"},
            {"Gladiator", "Action|Adventure|Drama", "2000"},
            {"Avatar", "Sci-Fi|Action|Adventure", "2009"},
            {"Titanic", "Drama|Romance", "1997"},
            {"Jurassic Park", "Action|Adventure|Sci-Fi", "1993"},
            {"The Avengers", "Action|Sci-Fi", "2012"},
            {"Spirited Away", "Animation|Adventure|Fantasy", "2001"},
            {"The Silence of the Lambs", "Crime|Drama|Thriller", "1991"},
            {"Goodfellas", "Crime|Drama", "1990"},
            {"Schindler's List", "Drama|History", "1993"},
            {"The Lord of the Rings: The Return of the King", "Action|Adventure|Fantasy", "2003"},
            {"Spider-Man: Into the Spider-Verse", "Animation|Action|Adventure", "2018"}
        };

        for (String[] item : initialMovies) {
            Movie movie = new Movie();
            movie.setTitle(item[0]);
            movie.setGenre(item[1]);
            movie.setReleaseYear(Integer.parseInt(item[2]));
            Movie savedMovie = movieRepository.save(movie);

            // Add seed ratings so trending queries work
            Rating r1 = new Rating();
            r1.setUser(demoUser);
            r1.setMovie(savedMovie);
            r1.setScore(4 + (savedMovie.getMovieId().intValue() % 2)); // 4 or 5 stars
            ratingRepository.save(r1);
        }

        System.out.println("Successfully seeded " + movieRepository.count() + " movies and ratings into PostgreSQL!");
    }
}
