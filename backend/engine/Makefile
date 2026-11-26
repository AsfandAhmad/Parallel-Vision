CC=gcc
CFLAGS=-O3 -march=native -fopenmp -Wall
photofilter: photofilter.c
	$(CC) $(CFLAGS) photofilter.c -o photofilter -lm
clean:
	rm -f photofilter
